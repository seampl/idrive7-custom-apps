'use strict';
const fs = require('fs');
const mgu = require('./kit/mgu');
const { scan } = require('./catalog');
const { Recorder } = require('./recorder');
const { upload, copyUsb, recordingInfo, MAX } = require('./export');
const { screen } = require('./export_screen');
const VEHICLE='de.bmw.infotainment.vehicle.Vehicle2', SPEED='statusCarSpeed2';
const CONDITION='de.bmw.infrastructure.VehicleCondition', STATE='VehicleCondition';
const { DATA } = require('./capture_plan');
const { Diagnostics, instancesFor } = require('./diagnostics');
const { runProbe, PLAN, TARGET, service, requestData } = require('./uds_probe');
const { startCanCapture } = require('./can_capture');
const conditionNumber = v => typeof v === 'number' ? v : ({ PARKEN_BN_NIO:1, PARKEN_BN_IO:2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG:3, WOHNEN:5, PRUEFEN_ANALYSE_DIAGNOSE:7, FAHRBEREITSCHAFT_HERSTELLEN:8, FAHREN:10, FAHRBEREITSCHAFT_BEENDEN:12 })[v];
mgu.run({
    async start(ctx) {
        const { ui, log, app, signals } = ctx;
        const rec = new Recorder(ctx.dataDir);
        let catalog=null, speed=null, speedAt=0, condition=null, status=fs.existsSync(rec.file)?'Last recording available':'Ready', mainVisible=false, busy=false, cancelUpload=null;
        let generation=0, subscriptions=[], gates=[], stopped=false, lastSpeed=null,lastState=null, capturing=false, diagnostics=null, canCapture=null;
        let probing=false, probeCancelled=false, probeResult=null;
        let latestInfo=null, previousInfo=null;
        const refreshLogs=()=>{latestInfo=recordingInfo(rec.file);previousInfo=recordingInfo(rec.previous);};
        const label=info=>info?info.mode+' '+info.session.slice(-6):'none';
        const bothAvailable=()=>!!(latestInfo&&previousInfo&&latestInfo.size+previousInfo.size<=MAX&&latestInfo.session!==previousInfo.session);
        refreshLogs();
        const probeSafe=()=>{const age=Date.now()-speedAt;return !stopped&&mainVisible&&speed===0&&age>=0&&age<=5000&&[7,8,10].includes(condition);};
        const parked=()=> !stopped && speed!==null && speed<=1 && (Date.now()-speedAt<=15000 || condition===5 || condition===7 || (condition>=1&&condition<=3));
        const qr=screen(ctx);
        const shown={};
        const render=()=>{
            if(!mainVisible)return;
            const rows={KFX_STATUS:rec.active&&!probing?'Recording - signs, camera and CAN':status,KFX_COUNT:'Samples: '+rec.count+' | skipped: '+rec.skipped,KFX_CANDIDATES:catalog?'Catalog: '+catalog.matches.length+' matches / '+catalog.inventory.length+' fields':'Catalog: not scanned',KFX_UDS_STATUS:probeResult||('ECU probe: '+(probeSafe()?'ready':'stop and switch ignition on')),KFX_LATEST_LOG:'Latest: '+label(latestInfo),KFX_PREVIOUS_LOG:'Previous: '+label(previousInfo)};
            Object.keys(rows).forEach(k=>{if(shown[k]!==rows[k]){shown[k]=rows[k];ui.text(k,rows[k]);}});
            const enabled={KFX_SCAN:!stopped&&!rec.active&&!busy,KFX_START:!stopped&&!rec.active&&!busy,KFX_STOP:rec.active&&!probeCancelled,KFX_UDS:probeSafe()&&!rec.active&&!busy,KFX_EXPORT:!stopped&&!rec.active&&!busy&&!!latestInfo,KFX_EXPORT_PREV:!stopped&&!rec.active&&!busy&&!!previousInfo,KFX_EXPORT_BOTH:!stopped&&!rec.active&&!busy&&bothAvailable(),KFX_USB:parked()&&!rec.active&&!busy&&fs.existsSync(rec.file)};
            Object.keys(enabled).forEach(k=>{const key=k+':enabled';if(shown[key]!==enabled[k]){shown[key]=enabled[k];ui.enabled(k,enabled[k]);}});
        };
        const release=()=>{capturing=false;generation++;if(canCapture){canCapture.stop();canCapture=null;}if(diagnostics)diagnostics.stop();diagnostics=null;const old=subscriptions;subscriptions=[];old.forEach(s=>Promise.resolve(s.shutdown()).catch(()=>{}));};
        const end=reason=>{release();if(rec.active)rec.stop(reason);refreshLogs();status='Stopped: '+reason;render();};
        const readCatalog=()=>{try{catalog=scan();status='Catalog scanned';return true;}catch(e){status='Catalog unavailable';return false;}};
        const guard=()=>{if(!parked()){status='Stop the car first (live speed required)';render();return false;}return true;};
        const watch=async (iface,handlers,gen,gate,instance)=>{
            instance=instance||'1';
            try {
                const sub=await signals.watch(iface,instance,handlers,log,iface===VEHICLE?{pollMs:2000}:undefined);
                if(stopped||(!gate&&(gen!==generation||!rec.active))){await sub.shutdown();return;}
                (gate?gates:subscriptions).push(sub);
                if(!gate&&diagnostics)diagnostics.add(iface,instance,sub);
            }catch(e){if(!gate&&gen===generation)rec.meta('subscription',{iface,instance,available:false,error:String(e&&e.message||e).slice(0,200)});}
        };
        const start=()=>{
            if(stopped||busy||rec.active)return;
            if(!catalog)readCatalog();
            try {
                const requested=Object.keys(DATA).map(iface=>({iface,fields:DATA[iface],instances:instancesFor(catalog,iface)}));
                rec.start(catalog,requested);
                if(lastSpeed!==null)rec.event(VEHICLE,SPEED,lastSpeed,true);
                if(lastState!==null)rec.event(CONDITION,STATE,lastState,true);
                capturing=true;
                const gen=++generation;
                canCapture=startCanCapture(rec,{live:()=>capturing&&rec.active&&gen===generation&&!stopped});
                diagnostics=new Diagnostics(rec,signals);
                requested.forEach(({iface,fields,instances})=>{
                    if(!instances.length)rec.meta('subscription',{iface,available:false,error:'No catalog instance'});
                    instances.forEach(instance=>{
                        const handlers={};
                        fields.forEach(field=>{handlers[field]=v=>{if(gen===generation&&rec.active)rec.event(iface,field,v,false,instance);};});
                        watch(iface,handlers,gen,false,instance);
                    });
                });
                status='Recording';
            }catch(e){release();if(rec.active)rec.stop('start error');refreshLogs();status='Cannot start recording';}
            render();
        };
        const cancelProbe=reason=>{
            if(!probing||probeCancelled)return;
            probeCancelled=true;status='ECU probe stopped: '+reason;
            rec.meta('uds_cancel',{reason});render();
        };
        const startProbe=async()=>{
            if(stopped||busy||rec.active||!probeSafe())return;
            busy=true;probing=true;probeCancelled=false;probeResult=null;
            status='Starting read-only KAFAS ECU probe';render();
            try {
                const requested=PLAN.map(p=>({ecu:TARGET,service:service(p),data:requestData(p),did:p.did,name:p.name}));
                rec.start(null,requested,'uds-probe');
                rec.event(VEHICLE,SPEED,lastSpeed,true);
                rec.event(CONDITION,STATE,lastState,true);
                rec.meta('uds_start',{ecu:TARGET,addressSource:'G20 SVT mapping in kit/runtime/ecus.js',services:[0x22,0x19],oneShot:true});
                const summary=await runProbe({
                    signals,log,
                    live:()=>probing&&!probeCancelled&&rec.active&&probeSafe(),
                    record:(kind,value)=>rec.meta(kind,value),
                    progress:text=>{if(!probeCancelled){status=text;render();}}
                });
                rec.meta('uds_summary',summary);
                probeResult='ECU: '+summary.positive+'/'+summary.planned+' replies'+(summary.SLI?' | SLI: '+summary.SLI.label:'')+(summary.variant?' | '+summary.variant.label:'');
                status='ECU probe: '+summary.reason;
                if(rec.active)rec.stop(summary.reason);
            }catch(e){
                const why=String(e&&e.message||e).slice(0,100);
                rec.meta('uds_error',{error:why});
                if(rec.active)rec.stop('probe error');
                status='ECU probe failed: '+why;
            }finally{probing=false;probeCancelled=false;busy=false;refreshLogs();render();}
        };
        const speedHandler=v=>{
            lastSpeed=v;
            const raw=v&&v.speedVehicleCentreOfGravity;
            speed=typeof raw==='number'&&isFinite(raw)&&raw>=0&&raw<65535?raw/64:null;
            speedAt=Date.now();
            rec.event(VEHICLE,SPEED,v);
            if(probing&&!probeSafe())cancelProbe('vehicle moved or speed unavailable');
            render();
        };
        const conditionHandler=v=>{
            lastState=v; condition=conditionNumber(v&&v.statusConditionVehicle);
            rec.event(CONDITION,STATE,v);
            if(probing&&!probeSafe())cancelProbe('ignition or vehicle state changed');
            if(capturing&&rec.active&&((condition>=1&&condition<=3)||condition===12))end('vehicle stopped');
            render();
        };
        watch(VEHICLE,{[SPEED]:speedHandler},0,true);
        watch(CONDITION,{[STATE]:conditionHandler},0,true);
        ui.onVisible((name,on)=>{if(name==='MAIN'){mainVisible=on;if(!on&&probing)cancelProbe('screen closed');if(on){Object.keys(shown).forEach(k=>delete shown[k]);render();}}});
        ui.onClick('KFX_SCAN',()=>{if(!stopped&&!rec.active&&!busy)readCatalog();render();});
        ui.onClick('KFX_START',start);
        ui.onClick('KFX_UDS',startProbe);
        ui.onClick('KFX_STOP',()=>{if(probing)cancelProbe('manual stop');else if(rec.active)end('manual stop');});
        const exportLogs=async selection=>{
            if(stopped||busy||rec.active)return;
            refreshLogs();
            if(selection==='latest'&&!latestInfo||selection==='previous'&&!previousInfo||selection==='both'&&!bothAvailable()){status='Selected logs unavailable or too large';render();return;}
            const files=selection==='both'?[rec.previous,rec.file]:selection==='previous'?rec.previous:rec.file;
            const description=selection==='both'?label(previousInfo)+' + '+label(latestInfo):label(selection==='previous'?previousInfo:latestInfo);
            busy=true;status='Exporting '+description;render();
            try{
                const url=await upload(files,require('./kit/tls_dates'),cancel=>{cancelUpload=cancel;},p=>{status='Uploading '+p.part+'/'+p.total+' ('+Math.ceil(p.bytes/1024)+' KiB)';render();});
                if(stopped)return;
                status='Export ready: '+description;
                await qr.show(url,description);
            }catch(e){const why=String(e&&e.message||'Unknown error').replace(/https?:[^ ]+/g,'[url]').slice(0,100);status='Export: '+why;log.warn('KAFAS export: '+why);}
            finally{cancelUpload=null;busy=false;render();}
        };
        ui.onClick('KFX_EXPORT',()=>exportLogs('latest'));
        ui.onClick('KFX_EXPORT_PREV',()=>exportLogs('previous'));
        ui.onClick('KFX_EXPORT_BOTH',()=>exportLogs('both'));
        ui.onClick('KFX_USB',()=>{if(!guard()||busy||rec.active||!fs.existsSync(rec.file))return;try{status=copyUsb(rec.file)?'Copied JSONL to USB':'No writable USB found';}catch(e){status='USB export failed';}render();});
        const timer=setInterval(()=>{
            rec.tick();if(probing&&!probeSafe())cancelProbe('live stationary gate lost');if(capturing&&!rec.active){release();refreshLogs();status='Stopped: '+rec.reason;}
            if(diagnostics)diagnostics.tick();
            render();
        },1000);
        app.on('shutdown',()=>{stopped=true;clearInterval(timer);if(probing)cancelProbe('app shutdown');release();if(rec.active)rec.stop('app shutdown');gates.forEach(s=>Promise.resolve(s.shutdown()).catch(()=>{}));if(cancelUpload)cancelUpload();qr.close();});
        render();
    }
});
