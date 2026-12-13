'use strict';
const fs=require('fs'),path=require('path');
const {ParkState,CHANNELS}=require('./audio_test');
const SCREEN='SL_AUDIO';
function setup(ctx,sound){
    const {ui,signals,log}=ctx,park=new ParkState(),cache={};
    const contexts=['CarPlay playing','CarPlay paused','FM / DAB radio','Bluetooth','No music'];
    let source=0,format=0,last='-',visible=false,timer=null;
    const set=(id,value,fn)=>{if(cache[id]===value)return;cache[id]=value;Promise.resolve().then(()=>fn(value)).catch(()=>{});};
    const text=(id,value)=>set(id,value,v=>ui.text(id,v));
    const enable=(id,value)=>set(id,!!value,v=>ui.enabled(id,v));
    const engine=sound.player;
    sound.listener=render;
    function render(){
        if(!visible)return;
        const ready=!!park.parked()&&!engine.busy&&!engine.locked;
        if(engine.busy&&!engine.cancel&&!park.parked())engine.stop();
        text('AT_PARK',park.text());text('AT_STATUS',engine.status);text('AT_ROUTE',engine.route);text('AT_PLAYER',engine.player);
        text('AT_STAGE',engine.stage);text('AT_CHANNELS',engine.channels);text('AT_CLEANUP',engine.cleanup);
        text('AT_LAST','Last result: '+last);
        ['AT_OVERLAY','AT_INTERRUPT','AT_MEDIA'].forEach(id=>enable(id,ready));
        enable('AT_RECOVER',!!park.parked()&&!engine.busy&&engine.locked);
        enable('AT_SCAN',!!park.parked()&&!engine.busy);enable('AT_STOP',engine.busy);
        enable('AT_CONTEXT',!engine.busy);enable('AT_FORMAT',!engine.busy);
        ['AT_MIX','AT_DUCK','AT_SWITCH','AT_SILENT','AT_DUCK_ONLY'].forEach(id=>enable(id,!!engine.last&&engine.last.context!=='Automatic camera warning'&&!engine.busy&&!!park.parked()));
    }
    ui.onClick('SL_AUDIO_TEST',()=>ui.open(SCREEN));
    ui.onClick('AT_BACK',()=>{visibility(false);return ui.close(SCREEN);});
    ui.onClick('AT_CONTEXT',ev=>{if(visible&&!engine.busy&&Number.isInteger(ev.row)&&contexts[ev.row])source=ev.row;});
    ui.onClick('AT_FORMAT',ev=>{if(visible&&!engine.busy&&(ev.row===0||ev.row===1))format=ev.row;});
    ui.onClick('AT_SCAN',()=>{if(visible&&park.parked())return engine.scan();});
    ui.onClick('AT_RECOVER',()=>{if(visible&&park.parked())return engine.recover();});
    CHANNELS.forEach(channel=>ui.onClick('AT_'+channel.toUpperCase(),()=>{if(visible&&park.parked())return engine.run(channel,format===0?'mp3':'wav',contexts[source]);}));
    ui.onClick('AT_STOP',()=>{if(visible)engine.stop();});
    const verdicts={AT_MIX:'Heard / music unchanged',AT_DUCK:'Heard / music quieter',AT_SWITCH:'Heard / source changed',AT_SILENT:'No sound',AT_DUCK_ONLY:'Music quieter / no beep'};
    Object.keys(verdicts).forEach(id=>ui.onClick(id,()=>{
        if(!visible||!park.parked()||!engine.last||engine.last.context==='Automatic camera warning')return;
        const r=engine.mark(verdicts[id]);if(!r)return;
        last=r.channel+' / '+r.context+' / '+r.verdict;
        try{fs.appendFileSync(path.join(ctx.dataDir||'.','audio-results.jsonl'),JSON.stringify(r)+'\n');}catch(e){log.warn('result save: '+e.message);}
        render();
    }));
    function visibility(v){
        if(visible===v)return;
        visible=v;
        if(timer){clearInterval(timer);timer=null;}
        if(!v){sound.close();park.stop();return;}
        Object.keys(cache).forEach(k=>delete cache[k]);
        sound.open(()=>visible&&ui.isVisible(SCREEN)&&!!park.parked());
        park.start(signals,log);
        ui.selected('AT_CONTEXT',source);ui.selected('AT_FORMAT',format);
        render();timer=setInterval(render,500);
    }
    ui.onVisible((name,v)=>{if(name===SCREEN)visibility(v);});
    if(ui.isVisible(SCREEN))visibility(true);
    ctx.app.on('shutdown',()=>visibility(false));
}
module.exports={setup};
