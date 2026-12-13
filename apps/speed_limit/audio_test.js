'use strict';
const fs=require('fs'),path=require('path');
const {clip}=require('./audio_test_tone');
const AM='org.genivi.am.commandinterface.CommandControl';
const MP='de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
const CHANNELS=['Overlay','Interrupt','Media'];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const id=n=>Number.isInteger(n)&&n>0&&n<=65535;
const ok=r=>r&&(r.amError==='E_OK'||r.amError===0);
const connectionId=c=>c.mainConnectionID===undefined?c.connectionID:c.mainConnectionID;
const active=c=>c.connectionState!=='CS_DISCONNECTED'&&c.connectionState!==4;
const short=v=>JSON.stringify(v===undefined?null:v).slice(0,200);
class ParkState{
    constructor(now){this.now=now||Date.now;this.speed=null;this.at=0;this.gear=null;this.selection=null;this.speedSub=null;this.gearSub=null;this.generation=0;}
    setSpeed(v){const x=v&&v.speedVehicleCentreOfGravity;this.speed=Number.isFinite(x)&&x>=0&&x<=25600?x*.015625:null;this.at=this.now();}
    setGear(v){const x=v&&v.statusActualStageDrive;this.gear=x==null?null:x===1||x==='P'?'P':String(x);}
    setSelection(v){const x=v&&v.statusGearSelectionDrive;this.selection=x==null?null:x===3||x==='P'?'P':String(x);}
    stage(){return this.gear===null?this.selection:this.gear;}
    parked(){return this.speedSub&&this.speedSub.available&&this.gearSub&&this.gearSub.available&&this.speed!==null&&this.now()-this.at<5000&&this.speed<1&&this.stage()==='P'&&(this.selection===null||this.selection==='P');}
    text(){return (this.parked()?'Ready: ':'Park in P: ')+(this.speed===null?'speed unknown':this.speed.toFixed(1)+' km/h')+' / selector '+(this.stage()||'?');}
    start(sig,log){
        this.stop();
        const generation=this.generation;
        const live=fn=>v=>{if(this.generation===generation)fn(v);};
        const watch=(iface,handlers,key)=>{
            Promise.resolve().then(()=>sig.watch(iface,'1',handlers,log,{pollMs:1500})).then(s=>{
                if(this.generation!==generation){if(s&&s.shutdown)return s.shutdown();return;}
                this[key]=s;
            }).catch(e=>{if(log)log.warn('Audio test park: '+String(e.message||e));});
        };
        watch('de.bmw.infotainment.vehicle.Vehicle2',{statusCarSpeed2:live(v=>this.setSpeed(v))},'speedSub');
        watch('de.bmw.infrastructure.VehicleInformation',{statusGearboxDrive:live(v=>this.setGear(v)),DataPowerTrain2:live(v=>this.setSelection(v))},'gearSub');
    }
    stop(){
        this.generation++;
        const subs=[this.speedSub,this.gearSub];
        this.speedSub=null;this.gearSub=null;this.speed=null;this.at=0;this.gear=null;this.selection=null;
        subs.forEach(s=>{if(s&&s.shutdown)Promise.resolve().then(()=>s.shutdown()).catch(()=>{});});
    }
}
class AudioTest{
    constructor(sig,park,notify,opts){
        this.sig=sig;this.park=park;this.notify=notify||(()=>{});this.wait=opts&&opts.wait||wait;
        this.log=opts&&opts.log||console;this.tmp=opts&&opts.tmp||'/tmp';
        this.status='Ready';this.route='-';this.player='-';this.channels='Channels: -';this.stage='Stage: -';this.busy=false;this.locked=false;this.cancel=false;this.last=null;this.am=null;this.pending=null;this.cleanup='Cleanup: -';
    }
    report(text){this.status=text;this.log.info('[Audio Test] '+text);this.notify();}
    call(p,m,a){return this.sig.call(p,m,a||{},2200);}
    guard(){if(this.cancel||!this.park())throw Error('Test stopped / not parked');}
    async list(method,key,aliases){
        const r=await this.call(this.am,method);
        const keys=[key].concat(aliases||[]);
        const found=r&&keys.find(k=>Array.isArray(r[k]));
        if(!ok(r)||!found){
            this.log.info('[Audio Test] '+method+' reply '+short(r));
            throw Error(method+': '+(!ok(r)?'AM error '+String(r&&r.amError):'missing '+key));
        }
        const rows=r[found];
        const valid=key==='listMainConnections'
            ? c=>c&&id(connectionId(c))&&id(c.sourceID)&&id(c.sinkID)
            : key==='listMainSources'
                ? c=>c&&id(c.sourceID)&&typeof c.name==='string'
                : c=>c&&id(c.sinkID)&&typeof c.name==='string';
        if(!rows.every(valid)){
            this.log.info('[Audio Test] '+method+' invalid rows '+short(r));
            throw Error(method+': invalid IDs');
        }
        return rows;
    }
    connections(){return this.list('getListMainConnections','listMainConnections',['listConnections']);}
    async ready(proxy){
        if(!proxy.isAvailable)return;
        for(let i=0;i<20;i++){if(proxy.isAvailable())return;await this.wait(250);}
        throw Error('Audio service not available');
    }
    async inventory(){
        if(!this.am)this.am=await this.sig.proxy(AM,'1');
        await this.ready(this.am);
        const sources=await this.list('getListMainSources','listMainSources'),sinks=await this.list('getListMainSinks','listMainSinks'),links=await this.connections();
        const front=sinks.filter(s=>s.name==='MediaSink_Front');
        if(front.length!==1||!id(front[0].sinkID))throw Error('MediaSink_Front unavailable');
        const sink=front[0].sinkID, names=new Map(sources.map(s=>[s.sourceID,s.name]));
        const current=links.filter(c=>c.sinkID===sink&&active(c)).map(c=>names.get(c.sourceID)||String(c.sourceID));
        this.channels='OAP: '+CHANNELS.map(c=>c+' '+(sources.some(s=>s.name==='OAPGeneric'+c)?'yes':'no')).join(' / ');
        this.route='Front: '+(current.join(', ')||'idle');
        this.log.info('[Audio Test] sources '+short(sources.filter(s=>/^OAPGeneric/i.test(s.name)))+' / '+this.route);
        return {sources,sink,links,current};
    }
    async verifyRelease(p){
        for(let i=0;i<16;i++){
            const links=await this.connections();
            if(!links.some(c=>c.sourceID===p.source&&active(c)))return true;
            if(i<15)await this.wait(250);
        }
        return false;
    }
    async release(p,note,retry){
        if(!p)return true;
        let stopOK=p.stopOK;
        if(!retry&&p.started&&p.mp){
            stopOK=true;
            for(const action of ['PRESS','RELEASE']){
                try{
                    const reply=await this.call(p.mp,'sendButtonEvent',{button:'STOP',action});note('STOP '+action,reply);
                    if(reply&&(reply.error||(reply.EntError!==undefined&&reply.EntError!=='OK'&&reply.EntError!==0)))stopOK=false;
                }catch(e){note('STOP error',e.message);stopOK=false;}
            }
            p.stopOK=stopOK;
        }
        if(p.owned!==null){
            const links=await this.connections(),c=links.find(c=>connectionId(c)===p.owned);
            if(c&&active(c)){
                if(c.sourceID!==p.source||c.sinkID!==p.sink)throw Error('Connection ID changed');
                const reply=await this.call(this.am,'disconnect',{mainConnectionID:p.owned});note('disconnect',reply);
                if(!ok(reply)&&!(reply&&reply.amError===undefined&&!reply.error))note('disconnect response',reply);
            }
        }
        if(!await this.verifyRelease(p))throw Error('OAP route still active');
        if(!p.started||stopOK)return true;
        const player=await this.sig.proxy(MP,'OapGeneric'+p.channel);
        try{
            await this.ready(player);
            const state=await player.getValue('playerState',1500);
            note('cleanup player',state);
            if(!/STOP|IDLE|NO_ITEM/i.test(short(state)))throw Error('Player stop not confirmed');
            return true;
        }finally{if(player.shutdown)try{await Promise.resolve(player.shutdown());}catch(e){}}
    }
    async recover(){
        if(this.busy||!this.park()||!this.locked)return;
        this.busy=true;this.cancel=false;
        try{
            await this.inventory();
            if(!this.pending)throw Error('Ownership unknown; restart MGU');
            const note=(k,v)=>this.log.info('[Audio Test] recover '+k+' '+short(v));
            await this.release(this.pending,note,true);
            this.pending=null;this.locked=false;this.cleanup='Cleanup: released';this.report('Audio released - ready');
        }catch(e){this.cleanup='Cleanup: '+String(e.message||e);this.report('Still locked - restart MGU');}
        finally{this.busy=false;this.notify();}
    }
    async scan(){
        if(this.busy||!this.park())return;
        this.busy=true;this.cancel=false;this.stage='Stage: inspect';
        try{await this.inventory();this.stage='Stage: routes OK';this.report('Routes inspected');}catch(e){this.report(e.message);}
        finally{this.busy=false;this.notify();}
    }
    stop(){if(this.cancel)return;this.cancel=true;this.notify();}
    async run(channel,format,context,sample){
        if(this.busy||this.locked||!this.park()||CHANNELS.indexOf(channel)<0)return;
        this.busy=true;this.cancel=false;this.player='-';this.last=null;this.stage='Stage: inventory';this.cleanup='Cleanup: pending';
        const result={channel,format,context,at:new Date().toISOString(),steps:[]};
        if(sample)result.clip=sample.label;
        const note=(k,v)=>{result.steps.push([k,v]);this.log.info('[Audio Test] '+k+' '+short(v));};
        let mp=null,owned=null,started=false,dir=null,file=null,source=null,sink=null,error=null;
        const connect=async()=>{
            this.guard();
            const before=await this.connections();this.guard();
            const existing=before.filter(c=>c.sourceID===source&&active(c));
            if(existing.length){
                if(existing.length===1&&existing[0].sinkID===sink&&started){note('player-routed',existing[0]);return;}
                throw Error('Channel already in use');
            }
            if(channel==='Media'&&before.some(c=>c.sinkID===sink&&active(c)))throw Error('Media test requires idle front sink');
            this.stage='Stage: '+channel+' connect';this.notify();
            let r;
            try{r=await this.call(this.am,'connect',{sourceID:source,sinkID:sink});}
            catch(e){this.locked=true;throw Error('Connect not confirmed; restart app before retrying');}
            note('connect',r);
            if(!ok(r))throw Error('Connect rejected: '+short(r));
            if(!id(r.mainConnectionID)||before.some(c=>connectionId(c)===r.mainConnectionID)){this.locked=true;throw Error('Connection ownership unknown');}
            owned=r.mainConnectionID;
        };
        try{
            this.report(channel+' / '+format+' - preparing');
            const inv=await this.inventory();this.guard();
            const matches=inv.sources.filter(s=>s.name==='OAPGeneric'+channel);
            if(matches.length!==1||!id(matches[0].sourceID))throw Error('Channel unavailable');
            source=matches[0].sourceID;sink=inv.sink;
            if(inv.links.some(c=>c.sourceID===source&&active(c)))throw Error('Channel already in use');
            if(channel==='Media'&&inv.current.length)throw Error('Media test requires idle front sink');
            this.stage='Stage: '+channel+' player';this.notify();
            mp=await this.sig.proxy(MP,'OapGeneric'+channel);await this.ready(mp);this.guard();
            dir=fs.mkdtempSync(path.join(this.tmp,'mgu-audio-test-'));fs.chmodSync(dir,0o755);
            file=path.join(dir,'alert.'+(format==='mp3'?'mp3':'wav'));fs.writeFileSync(file,sample?sample.buffer:clip(format));fs.chmodSync(file,0o644);
            if(channel==='Media')await connect();
            this.guard();
            const fresh=await this.connections();this.guard();
            if(fresh.some(c=>c.sourceID===source&&active(c)&&connectionId(c)!==owned))throw Error('Channel became busy');
            started=true;this.stage='Stage: '+channel+' playFile';this.notify();
            const played=await this.call(mp,'playFile',{path:file,languageCode:0});
            note('playFile',played);
            if(!played||played.error||!(played.EntError===undefined||played.EntError==='OK'||played.EntError===0))throw Error('Player rejected: '+String(played&&(played.EntError||played.error)||'no reply').slice(0,70));
            this.guard();
            if(channel!=='Media')await connect();
            this.guard();
            this.stage='Stage: '+channel+' observe';this.report(channel+' - listen for '+(sample?sample.label:'double beep'));
            const polls=sample?Math.ceil((sample.durationMs+300)/400):5;
            for(let i=0;i<polls;i++){
                await this.wait(400);this.guard();
                let state,tm;
                try{state=await mp.getValue('playerState',800);}catch(e){state='unavailable';}
                try{tm=await mp.getValue('currentItemTime',800);}catch(e){tm=null;}
                note('player',[state,tm]);
                this.player=short(state)+' / '+(tm&&tm.elapsed!==undefined?tm.elapsed+' ms':'time ?');
                this.notify();
                if(!sample&&i===2&&/PLAYER_STATE_STOP/.test(short(state)))break;
                if(sample&&i>=2&&/PLAYER_STATE_STOP/.test(short(state))&&tm&&Number(tm.elapsed)>=sample.durationMs-150)break;
            }
        }catch(e){error=e.message||String(e);note('error stage',this.stage);note('error',error);}
        finally{
            if(source!==null&&(started||owned!==null)){
                const p={source,sink,channel,owned,started,mp,stopOK:!started};
                try{
                    await this.release(p,note,false);
                    this.pending=null;this.locked=false;this.cleanup='Cleanup: released';
                }catch(e){
                    note('cleanup error',e.message);this.pending=p;this.locked=true;this.cleanup='Cleanup: '+String(e.message||e);
                }
            }else this.cleanup='Cleanup: no playback';
            if(file)try{fs.unlinkSync(file);}catch(e){}
            if(dir)try{fs.rmdirSync(dir);}catch(e){}
            if(mp&&mp.shutdown)try{await Promise.resolve(mp.shutdown());}catch(e){}
            if(this.pending)this.pending.mp=null;
            if(source!==null)try{await this.inventory();}catch(e){note('route check error',e.message);}
            result.error=error;result.locked=this.locked;result.route=this.route;result.player=this.player;result.stage=this.stage;result.cleanup=this.cleanup;
            if(!error)this.stage='Stage: finished';
            this.last=result;this.busy=false;
            this.report((error?'Test: '+error:'Test finished - select what you heard')+(this.locked?' / release required':''));
        }
    }
    mark(verdict){
        if(!this.last||this.busy)return null;
        this.last.verdict=verdict;this.log.info('[Audio Test] RESULT '+JSON.stringify(this.last));return this.last;
    }
}
module.exports={AudioTest,ParkState,CHANNELS};
