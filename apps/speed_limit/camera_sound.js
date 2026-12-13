'use strict';
const {AudioTest}=require('./audio_test');
const {groundScale}=require('./limitpack');
const {voiceFor,voiceSample,beepSample}=require('./camera_voice');
const MEMORY_MS=120000;
class CameraSound {
    constructor(signals,allowed,log,player,settings){
        this.allowed=allowed;this.log=log;this.manual=false;this.manualPark=()=>false;
        this.listener=null;this.recent=[];this.stopped=false;this.settings=settings||(()=>({mode:'beep',volume:100}));
        this.player=player||new AudioTest(signals,()=>!this.stopped&&(this.manual?this.manualPark():this.allowed()),()=>this.changed(),{log});
    }
    changed(){
        if(this.listener)this.listener();
        if(!this.manual&&!this.player.busy&&this.player.am){
            const proxy=this.player.am;this.player.am=null;
            if(proxy.shutdown)Promise.resolve().then(()=>proxy.shutdown()).catch(()=>{});
        }
    }
    open(park){
        this.manual=true;this.manualPark=park;
        if(this.player.busy)this.player.stop();
    }
    close(){
        if(!this.manual)return;
        if(this.player.busy)this.player.stop();
        this.manual=false;this.manualPark=()=>false;this.changed();
    }
    cancel(){
        if(!this.manual&&this.player.busy)this.player.stop();
    }
    shutdown(){
        this.stopped=true;if(this.player.busy)this.player.stop();
        this.manual=false;this.changed();
    }
    update(camera,now){
        if(!this.allowed()){this.cancel();return false;}
        if(this.stopped||this.manual||this.player.busy||this.player.locked||!camera)return false;
        if(!Number.isFinite(camera.x)||!Number.isFinite(camera.y)||!Number.isFinite(camera.dist))return false;
        this.recent=this.recent.filter(c=>now-c.at<MEMORY_MS);
        const scale=groundScale(camera.y);
        if(this.recent.some(c=>Math.hypot(c.x-camera.x,c.y-camera.y)*scale<=50))return false;
        const cfg=this.settings();
        if(cfg.mode==='off')return false;
        let sample=null;
        try{sample=cfg.mode==='voice'?voiceSample(voiceFor(camera),cfg.volume):beepSample(cfg.volume,'mp3');}
        catch(e){this.log.warn('camera voice: '+String(e.message||e));sample=beepSample(cfg.volume,'mp3');}
        this.recent.push({x:camera.x,y:camera.y,at:now});
        if(this.recent.length>32)this.recent.shift();
        this.log.info('camera sound: '+(camera.source||'OSM')+' / '+Math.round(camera.dist)+' m');
        const args=['Overlay',sample?sample.format:'mp3','Automatic camera warning'];if(sample)args.push(sample);
        Promise.resolve(this.player.run.apply(this.player,args)).catch(e=>this.log.warn('camera sound: '+String(e.message||e)));
        return true;
    }
}
module.exports={CameraSound};
