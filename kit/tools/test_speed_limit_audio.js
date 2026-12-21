'use strict';
const assert=require('assert'),fs=require('fs');
const {AudioTest,ParkState}=require('../../apps/speed_limit/audio_test');
const {clip,wav}=require('../../apps/speed_limit/audio_test_tone');
const {CameraSound}=require('../../apps/speed_limit/camera_sound');
const {VOICES,voiceFor,voiceSample,beepSample,volume,mode}=require('../../apps/speed_limit/camera_voice');
const crypto=require('crypto'),path=require('path');
const hashes=['c0501b6d3972791012c15add218a92a03b0ef97f1248308028d292ef337bfe24','0f6ae9f7f0248425c31156d73bd61125af0d7555ddcb7da8d3e83c43f0989af4','86e34ea4c1618d00319b5bce3f52e10589b33fc2ef1614219f05e67b17c4d44d','bc1df6eaaeab398a4d92a4e709ba81ca232449feb4293a77430838b1cd938317','d5c90d551af48748a5e6c7ea1075037fcb5d755988b57e78b8f61eec239c7f6c'];
for(let i=0;i<VOICES.length;i++){
    const name=VOICES[i],file=path.join(__dirname,'../../apps/speed_limit/voice_'+name+'.pcmgz');
    assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hashes[i]);
    const full=voiceSample(name,100),quiet=voiceSample(name,25);
    assert.strictEqual(full.buffer.toString('ascii',0,4),'RIFF');assert.strictEqual(full.buffer.readUInt32LE(24),44100);
    assert.strictEqual(full.buffer.readUInt32LE(40),full.buffer.length-44);
    assert.strictEqual(full.durationMs,quiet.durationMs);assert(full.durationMs>2000&&full.durationMs<5000);
    let peak=0;for(let j=44;j<full.buffer.length;j+=2){const n=full.buffer.readInt16LE(j);peak=Math.max(peak,Math.abs(n));assert(Math.abs(quiet.buffer.readInt16LE(j)-Math.round(n/4))<=1);}
    assert(peak>1000&&peak<24000);
}
assert.strictEqual(voiceFor({source:'OSM'}),'speed_camera');
assert.strictEqual(voiceFor({kind:'Mobile',potential:true}),'possible_control');
assert.strictEqual(voiceFor({kind:'TronconDebut'}),'average_speed');
assert.strictEqual(voiceFor({kind:'FeuRouge'}),'red_light');
assert.strictEqual(voiceFor({kind:'Unknown',potential:true}),'possible_control');
assert.strictEqual(mode({get:k=>k==='cameraSound'?false:'voice'}),'off');
assert.strictEqual(volume(undefined),75);assert.strictEqual(beepSample(100,'mp3'),null);
assert.strictEqual(beepSample(50,'mp3').format,'wav');
assert.strictEqual(clip('mp3').length,4128);
assert.strictEqual(wav().toString('ascii',0,4),'RIFF');
assert.strictEqual(wav().readUInt32LE(24),44100);
let now=1000;const g=new ParkState(()=>now);g.speedSub={available:true};g.gearSub={available:true};
assert(!g.parked());g.setSpeed({speedVehicleCentreOfGravity:0});assert(!g.parked());g.setGear({statusActualStageDrive:1});assert(g.parked());
g.setSelection({statusGearSelectionDrive:4});assert(!g.parked());g.setSelection({statusGearSelectionDrive:3});assert(g.parked());
now+=6000;assert(!g.parked());
function fake(occupied,variant){
    let delay=0,disconnects=0;
    const calls=[],links=occupied?[{mainConnectionID:4,sourceID:9,sinkID:10,connectionState:'CS_CONNECTED'}]:[];
    const sig={proxy:async(i,n)=>({n,getValue:async()=>({elapsed:100})}),call:async(p,m,a)=>{
        calls.push(m);
        if(m==='getListMainSources')return {amError:0,listMainSources:[{name:'OAPGenericOverlay',sourceID:1},{name:'OAPGenericInterrupt',sourceID:2},{name:'OAPGenericMedia',sourceID:3},{name:'CarPlayMedia',sourceID:9}]};
        if(m==='getListMainSinks')return {amError:0,listMainSinks:[{name:'MediaSink_Front',sinkID:10}]};
        if(m==='getListMainConnections'){
            if(delay>0&&--delay===0){const ix=links.findIndex(c=>c.mainConnectionID===7);if(ix>=0)links.splice(ix,1);}
            if(variant==='invalid')return {amError:0,listConnections:[{mainConnectionID:4}]};
            if(variant==='error')return {amError:1,listConnections:[]};
            if(variant==='missing')return {amError:0};
            if(variant==='mgu')return {amError:'E_OK',listConnections:links.slice()};
            return {amError:0,listMainConnections:links.slice()};
        }
        if(m==='connect'){links.push({mainConnectionID:7,sourceID:a.sourceID,sinkID:a.sinkID,connectionState:'CS_CONNECTED'});return {amError:0,mainConnectionID:7};}
        if(m==='disconnect'){assert.strictEqual(a.mainConnectionID,7);disconnects++;
            if(variant==='delayed'){delay=4;return {amError:0};}
            if(variant==='recover'&&disconnects===1)return {amError:0};
            links.splice(links.findIndex(c=>c.mainConnectionID===7),1);return {amError:0};}
        if(m==='playFile'){assert(fs.existsSync(a.path));return {EntError:'OK'};}
        return {EntError:'OK'};
    }};return {sig,calls,links};
}
(async()=>{
    let f=fake(true),a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{},log:{info(){}}});
    await a.run('Overlay','mp3','CarPlay playing');assert.strictEqual(a.last.error,null);assert(f.calls.indexOf('playFile')<f.calls.indexOf('connect'));assert.deepStrictEqual(f.links.map(c=>c.mainConnectionID),[4]);
    await a.run('Media','wav','CarPlay playing');assert(/idle/.test(a.last.error));
    const speech=voiceSample('possible_control',75);let polls=0;
    f=fake(true);a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{polls++;},log:{info(){}}});
    await a.run('Overlay','wav','CarPlay playing',speech);assert.strictEqual(a.last.error,null);assert.strictEqual(a.last.clip,'possible_control');assert(polls>=Math.ceil(speech.durationMs/400));assert.deepStrictEqual(f.links.map(c=>c.mainConnectionID),[4]);
    f=fake(false);a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{},log:{info(){}}});
    await a.run('Media','wav','No music');assert.strictEqual(a.last.error,null);assert(f.calls.indexOf('connect')<f.calls.indexOf('playFile'));assert.strictEqual(f.links.length,0);
    f=fake(true);a=new AudioTest(f.sig,()=>false,()=>{},{wait:async()=>{},log:{info(){}}});await a.run('Interrupt','mp3','CarPlay playing');assert.strictEqual(f.calls.length,0);
    f=fake(true);a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{a.stop();},log:{info(){}}});await a.run('Interrupt','wav','CarPlay playing');assert(/stopped/.test(a.last.error));assert.deepStrictEqual(f.links.map(c=>c.mainConnectionID),[4]);
    f=fake(true,'mgu');a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{},log:{info(){}}});
    await a.scan();assert.strictEqual(a.status,'Routes inspected');assert(a.channels.includes('Interrupt yes'));
    await a.run('Interrupt','mp3','CarPlay playing');assert.strictEqual(a.last.error,null);assert(f.calls.includes('playFile'));assert.deepStrictEqual(f.links.map(c=>c.mainConnectionID),[4]);
    for(const variant of ['invalid','error','missing']){
        f=fake(true,variant);a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{},log:{info(){}}});
        await a.run('Overlay','wav','CarPlay playing');assert(a.last.error);assert(!f.calls.includes('playFile'));assert(!f.calls.includes('connect'));assert(!f.calls.includes('disconnect'));
    }
    f=fake(true,'delayed');a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{},log:{info(){}}});
    await a.run('Overlay','mp3','CarPlay playing');assert(!a.locked);assert.deepStrictEqual(f.links.map(c=>c.mainConnectionID),[4]);
    await a.run('Interrupt','wav','CarPlay playing');assert(!a.locked);
    f=fake(true,'recover');a=new AudioTest(f.sig,()=>true,()=>{},{wait:async()=>{},log:{info(){}}});
    await a.run('Overlay','mp3','CarPlay playing');assert(a.locked);assert(a.pending);assert(/still active/.test(a.cleanup));
    await a.recover();assert(!a.locked);assert.deepStrictEqual(f.links.map(c=>c.mainConnectionID),[4]);
    let enabled=true,played=[],stops=0;
    const player={busy:false,locked:false,am:null,run:(...args)=>{played.push(args);return Promise.resolve();},stop:()=>{stops++;}};
    const sound=new CameraSound(null,()=>enabled,{info(){},warn(){}},player);
    const cam={x:0,y:0,dist:350,source:'OSM'};
    assert(sound.update(cam,1000));assert(!sound.update(Object.assign({},cam,{dist:300}),1500));
    assert(!sound.update(null,2000));assert(!sound.update({x:20,y:10,dist:250,source:'Lufop'},2500));
    assert(sound.update({x:150,y:0,dist:350},3000));assert.strictEqual(played.length,2);
    assert.deepStrictEqual(played[0],['Overlay','mp3','Automatic camera warning']);
    player.busy=true;assert(!sound.update({x:300,y:0,dist:350},4000));
    sound.open(()=>true);assert.strictEqual(stops,1);player.busy=false;
    assert(!sound.update({x:300,y:0,dist:350},4500));sound.close();
    enabled=false;assert(!sound.update({x:300,y:0,dist:350},5000));enabled=true;
    player.locked=true;assert(!sound.update({x:300,y:0,dist:350},5500));player.locked=false;
    assert(sound.update({x:300,y:0,dist:350},6000));assert(sound.update(cam,122000));
    sound.shutdown();assert(!sound.update({x:600,y:0,dist:350},123000));
    const spoken=new CameraSound(null,()=>true,{info(){},warn(){}},player,()=>({mode:'voice',volume:75}));
    assert(spoken.update({x:900,y:0,dist:500,kind:'Mobile',potential:true},124000));assert.strictEqual(played[played.length-1][3].label,'possible_control');
    const gate=new ParkState(()=>1000),subs=[],pending=[];
    const sig={watch:(iface,instance,handlers)=>new Promise(resolve=>pending.push({handlers,resolve}))};
    gate.start(sig,{warn(){}});await Promise.resolve();assert.strictEqual(pending.length,2);
    pending[0].handlers.statusCarSpeed2({speedVehicleCentreOfGravity:0});
    pending[1].handlers.statusGearboxDrive({statusActualStageDrive:1});
    gate.stop();
    pending.forEach(p=>p.resolve({available:true,shutdown:()=>{subs.push(1);return Promise.resolve();}}));
    await new Promise(resolve=>setImmediate(resolve));assert.strictEqual(subs.length,2);assert(!gate.parked());
    console.log('PASS audio clips, park gate, routing order, ownership, cancellation, late subscription disposal');
})().catch(e=>{console.error(e);process.exit(1);});
