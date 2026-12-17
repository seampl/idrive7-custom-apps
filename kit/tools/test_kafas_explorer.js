'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto'),EventEmitter=require('events');
const {scan}=require('../../apps/kafas_explorer/catalog');
const {Recorder,MAX_MS,signature}=require('../../apps/kafas_explorer/recorder');
const {seal,attachmentId,upload,PART_LIMIT}=require('../../apps/kafas_explorer/export');
const {PLAN,DATA}=require('../../apps/kafas_explorer/capture_plan');
const spec=require('../../apps/kafas_explorer/app.json');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kfx-test-'));
const clean=()=>fs.readdirSync(dir).forEach(n=>fs.unlinkSync(path.join(dir,n)));

async function testCaptureControls(){
    const vm=require('vm');
    const source=fs.readFileSync(path.join(__dirname,'../../apps/kafas_explorer/main.js'),'utf8');
    const clicks={}, fields={}, enabled={};
    const app=new EventEmitter();
    let visible, timer, starts=0, stops=0, scans=0, uploads=0, qrShows=0, cancels=0, finishUpload, rec;
    class FakeRecorder {
        constructor(){rec=this;this.file='recording.jsonl';this.active=false;this.count=0;this.skipped=0;}
        start(catalog){assert(catalog);this.active=true;starts++;}
        stop(){this.active=false;stops++;}
        event(){}
        meta(){}
        tick(){}
    }
    const ui={text(){},enabled(k,v){enabled[k]=v;},onVisible(fn){visible=fn;},onClick(k,fn){clicks[k]=fn;}};
    const ctx={ui,app,log:{warn(){}},dataDir:dir,signals:{watch(iface,instance,handlers){Object.assign(fields,handlers);return Promise.resolve({available:true,shutdown(){}});}}};
    const mocks={'fs':{existsSync:()=>true},'./kit/mgu':{run(impl){return impl.start(ctx);}},'./catalog':{scan(){scans++;return {matches:[],inventory:[]};}},'./recorder':{Recorder:FakeRecorder},'./export':{upload(file,transport,onRequest){uploads++;onRequest(()=>{cancels++;});return new Promise(resolve=>{finishUpload=resolve;});},copyUsb(){throw Error('USB must be blocked');}},'./export_screen':{screen(){return {close(){},show(url){assert.strictEqual(url,'url');qrShows++;}};}},'./capture_plan':{DATA},'./kit/tls_dates':{}};
    vm.runInNewContext(source,{require:k=>{assert(mocks[k],k);return mocks[k];},setInterval:fn=>{timer=fn;return 1;},clearInterval(){},Date,Promise,console});
    visible('MAIN',true);
    assert.strictEqual(enabled.KFX_START,true);
    assert.strictEqual(enabled.KFX_EXPORT,true);
    fields.statusCarSpeed2({speedVehicleCentreOfGravity:6400});
    timer();
    assert.strictEqual(enabled.KFX_SCAN,true);
    assert.strictEqual(enabled.KFX_START,true);
    clicks.KFX_START();
    assert.strictEqual(starts,1);assert.strictEqual(scans,1);assert(rec.active);
    assert.strictEqual(enabled.KFX_START,false);assert.strictEqual(enabled.KFX_STOP,true);
    clicks.KFX_START();assert.strictEqual(starts,1);
    clicks.KFX_STOP();assert.strictEqual(stops,1);assert(!rec.active);
    assert.strictEqual(enabled.KFX_START,true);assert.strictEqual(enabled.KFX_EXPORT,true);
    const pending=clicks.KFX_EXPORT();assert.strictEqual(uploads,1);assert.strictEqual(enabled.KFX_EXPORT,false);
    fields.statusCarSpeed2({speedVehicleCentreOfGravity:7680});timer();assert.strictEqual(cancels,0);
    finishUpload('url');await pending;assert.strictEqual(qrShows,1);assert.strictEqual(cancels,0);
    clicks.KFX_USB();assert.strictEqual(uploads,1);
    clicks.KFX_SCAN();assert.strictEqual(scans,2);
    clicks.KFX_START();assert.strictEqual(starts,2);
    clicks.KFX_STOP();
    app.emit('shutdown');
    console.log('PASS passenger capture and phone export independent of speed; USB remains stationary-only');
}

async function run(){
    await testCaptureControls();
    const sample={interfaces:{'de.bmw.Test':{fields:{status:{dataRef:'outer',getter:{id:1},notifier:{}},unrelated:{dataRef:'plain',getter:{id:2}}}},'de.bmw.dass.GapVehicleAhead':{fields:{data:{dataRef:'plain',notifier:{}}}},'other.Service':{fields:{speedLimit:{notifier:{}}}}},datatypes:{outer:{type:'struct',members:[{name:'item',dataRef:'nested'}]},nested:{type:'struct',members:[{name:'trafficSignSpeedLimit',dataRef:'plain'}]},plain:{type:'uint'}}};
    const file=path.join(dir,'catalog.json');fs.writeFileSync(file,JSON.stringify(sample));
    const cat=scan(file);assert.strictEqual(cat.inventory.length,3);assert.strictEqual(cat.matches.length,2);
    assert(cat.matches.some(m=>m.members.includes('item.trafficSignSpeedLimit')));
    let now=100000;
    const rec=new Recorder(dir,{now:()=>now,cap:10000});
    assert(rec.start(cat,[{iface:'de.bmw.Test',fields:['status']}]));
    rec.event('de.bmw.Test','status',{sign:70});
    now+=100;rec.event('de.bmw.Test','status',{sign:70,counter:1});
    now+=150;rec.event('de.bmw.Test','status',{sign:90});
    assert.strictEqual(rec.count,2);assert.strictEqual(rec.skipped,1);
    now+=MAX_MS;rec.tick();assert(!rec.active);
    const original=fs.readFileSync(rec.file);
    const rows=original.toString('utf8').trim().split('\n').map(JSON.parse);
    assert.strictEqual(rows[0].catalog.matches.length,2);
    assert.strictEqual(rows[1].value.sign,70);
    assert.strictEqual(rows[2].value.sign,90);
    assert.strictEqual(rows[3].reason,'time limit');
    assert.deepStrictEqual(rows[3].fields['de.bmw.Test.status'],{received:3,written:2,skipped:1});
    assert.strictEqual(signature('x','functionalLibraryData',{speed:10,xSpeedLimitAssist:{sliValue:50}}),signature('x','functionalLibraryData',{speed:11,xSpeedLimitAssist:{sliValue:50}}));
    assert.notStrictEqual(signature('x','functionalLibraryData',{xSpeedLimitAssist:{sliValue:50}}),signature('x','functionalLibraryData',{xSpeedLimitAssist:{sliValue:70}}));
    Object.keys(PLAN).forEach(i=>{assert.deepStrictEqual(DATA[i],Object.keys(PLAN[i]));Object.keys(PLAN[i]).forEach(f=>assert.strictEqual(spec.signals[i][f],PLAN[i][f]));});
    assert(DATA['de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl'].includes('displaySpeedLimitAndNoPassingRestriction'));
    assert(rec.start(cat,[]));rec.event('x','y',{long:'x'.repeat(10000)});assert(!rec.active);assert(fs.readFileSync(rec.previous).equals(original));
    const bytes=Buffer.from('test-private-recording'),key=crypto.randomBytes(32),iv=crypto.randomBytes(12),cipher=seal(bytes,key,iv);
    function unseal(buf,k){assert.strictEqual(buf.slice(0,4).toString(),'KFX1');const d=crypto.createDecipheriv('aes-256-gcm',k,buf.slice(4,16));d.setAuthTag(buf.slice(16,32));return Buffer.concat([d.update(buf.slice(32)),d.final()]);}
    assert(unseal(cipher,key).equals(bytes));
    const altered=Buffer.from(cipher);altered[altered.length-1]^=1;assert.throws(()=>unseal(altered,key));
    assert.strictEqual(attachmentId('https://ntfy.sh/file/Abc_123.bin'),'Abc_123.bin');assert.throws(()=>attachmentId('https://evil.example/file/a.bin'));
    let sent;
    const transport={request(options,cb){assert.strictEqual(options.hostname,'ntfy.sh');assert.strictEqual(options.method,'PUT');assert(options.path.indexOf('/bmw_kfx_')===0);const req=new EventEmitter();req.destroy=()=>{};req.end=body=>{sent=body;const res=new EventEmitter();res.statusCode=200;cb(res);res.emit('data',Buffer.from(JSON.stringify({attachment:{url:'https://ntfy.sh/file/Abc_123.bin'}})));res.emit('end');};return req;}};
    const url=await upload(rec.previous,transport);assert(url.indexOf('https://seampl.github.io/idrive7-custom-apps/kafas.html#id=Abc_123.bin&k=')===0);
    const exportKey=Buffer.from(url.split('&k=')[1],'hex');
    assert(require('zlib').gunzipSync(unseal(sent,exportKey)).equals(original));assert(sent.indexOf(Buffer.from('trafficSignSpeedLimit'))===-1);
    const large=crypto.randomBytes(4000000);fs.writeFileSync(file,large);
    const parts=[],progress=[];
    const multipart={request(options,cb){const req=new EventEmitter();req.destroy=()=>{};req.end=body=>{assert(body.length<=PART_LIMIT);parts.push(body);const res=new EventEmitter();res.statusCode=200;cb(res);res.emit('data',Buffer.from(JSON.stringify({attachment:{url:'https://ntfy.sh/file/Part'+parts.length+'.bin'}})));res.emit('end');};return req;}};
    const multi=await upload(file,multipart,null,p=>progress.push(p));assert.strictEqual(parts.length,3);assert.strictEqual(progress.length,3);
    assert(multi.indexOf('Part1.bin%2CPart2.bin%2CPart3.bin')>=0);
    assert(unseal(Buffer.concat(parts),Buffer.from(multi.split('&k=')[1],'hex')).equals(large));
    assert(fs.readFileSync(file).equals(large));
    Object.keys(spec.signals).forEach(i=>Object.keys(spec.signals[i]).forEach(f=>{if(f[0]!=='_')assert(/^[rs]+$/.test(spec.signals[i][f]));}));
    assert.strictEqual(spec.autostart,false);
    assert(/^[A-Z0-9]{4}$/.test(spec.loggingId), 'Invalid BMW loggingId');
    assert.strictEqual(spec.loggingId,'OAKF');
    assert.strictEqual(rows[0].appVersion,spec.version);
    console.log('PASS KAFAS nested signal inventory, bounded JSONL, private encryption and upload response');
}
run().then(()=>{clean();fs.rmdirSync(dir);},e=>{clean();fs.rmdirSync(dir);console.error(e);process.exitCode=1;});
