'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto'),EventEmitter=require('events');
const {scan}=require('../../apps/kafas_explorer/catalog');
const {Recorder,MAX_MS,signature}=require('../../apps/kafas_explorer/recorder');
const {seal,attachmentId,upload,recordingInfo,readPayload,PART_LIMIT,MAX}=require('../../apps/kafas_explorer/export');
const {PLAN,DATA}=require('../../apps/kafas_explorer/capture_plan');
const {Diagnostics,instancesFor,POLL_MS,RETRY_MS}=require('../../apps/kafas_explorer/diagnostics');
const spec=require('../../apps/kafas_explorer/app.json');
const {TARGET,IFACE,INSTANCE,PLAN:UDS_PLAN,OPTIONS,decode,allowedRequest,guardedSignals,runProbe,service,requestData}=require('../../apps/kafas_explorer/uds_probe');
const {Diag}=require('../runtime/diag');
const {inventory,parseLine,startCanCapture,FILTER,PERIOD_MS,MAX_CAPTURED,MAX_RECORDED}=require('../../apps/kafas_explorer/can_capture');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kfx-test-'));
const clean=()=>fs.readdirSync(dir).forEach(n=>fs.unlinkSync(path.join(dir,n)));

async function testCaptureControls(){
    const vm=require('vm');
    const source=fs.readFileSync(path.join(__dirname,'../../apps/kafas_explorer/main.js'),'utf8');
    const clicks={}, fields={}, enabled={};
    const app=new EventEmitter();
    let visible, timer, starts=0, stops=0, scans=0, uploads=0, qrShows=0, cancels=0, finishUpload, rec, probes=0, finishProbe, probeOpts, canStarts=0, canStops=0, uploadedFile, qrLabel, currentInfo={mode:'Sensors',session:'0000000000000001',size:50}, prevInfo=null;
    class FakeRecorder {
        constructor(){rec=this;this.file='recording.jsonl';this.previous='previous.jsonl';this.active=false;this.count=0;this.skipped=0;}
        start(catalog,requested,mode){assert(catalog||mode==='uds-probe');prevInfo=currentInfo;currentInfo={mode:mode==='uds-probe'?'ECU':'Sensors',session:'000000000000000'+(starts+2),size:50};this.active=true;starts++;}
        stop(){this.active=false;stops++;}
        event(){}
        meta(){}
        tick(){}
    }
    const ui={text(){},enabled(k,v){enabled[k]=v;},onVisible(fn){visible=fn;},onClick(k,fn){clicks[k]=fn;}};
    const ctx={ui,app,log:{warn(){}},dataDir:dir,signals:{watch(iface,instance,handlers){Object.assign(fields,handlers);return Promise.resolve({available:true,shutdown(){}});}}};
    const mocks={'fs':{existsSync:()=>true},'./kit/mgu':{run(impl){return impl.start(ctx);}},'./catalog':{scan(){scans++;return {matches:[],inventory:[]};}},'./recorder':{Recorder:FakeRecorder},'./export':{MAX,recordingInfo(file){return file==='recording.jsonl'?currentInfo:prevInfo;},upload(file,transport,onRequest){uploadedFile=file;uploads++;onRequest(()=>{cancels++;});return new Promise(resolve=>{finishUpload=resolve;});},copyUsb(){throw Error('USB must be blocked');}},'./export_screen':{screen(){return {close(){},show(url,description){assert.strictEqual(url,'url');qrLabel=description;qrShows++;}};}},'./capture_plan':{DATA},'./diagnostics':{Diagnostics,instancesFor},'./uds_probe':{PLAN:UDS_PLAN,TARGET,service,requestData,runProbe(opts){probes++;probeOpts=opts;assert(opts.live());return new Promise(resolve=>{finishProbe=resolve;});}},'./can_capture':{startCanCapture(rec,opts){assert(opts.live());canStarts++;return {stop(){canStops++;}};}},'./kit/tls_dates':{}};
    vm.runInNewContext(source,{require:k=>{assert(mocks[k],k);return mocks[k];},setInterval:fn=>{timer=fn;return 1;},clearInterval(){},Date,Promise,console});
    visible('MAIN',true);
    assert.strictEqual(enabled.KFX_START,true);
    assert.strictEqual(enabled.KFX_EXPORT,true);assert.strictEqual(enabled.KFX_UDS,false);
    fields.statusCarSpeed2({speedVehicleCentreOfGravity:6400});
    timer();
    assert.strictEqual(enabled.KFX_SCAN,true);
    assert.strictEqual(enabled.KFX_START,true);
    clicks.KFX_START();
    assert.strictEqual(starts,1);assert.strictEqual(scans,1);assert(rec.active);assert.strictEqual(canStarts,1);
    assert.strictEqual(enabled.KFX_START,false);assert.strictEqual(enabled.KFX_STOP,true);
    clicks.KFX_START();assert.strictEqual(starts,1);
    clicks.KFX_STOP();assert.strictEqual(stops,1);assert(!rec.active);assert.strictEqual(canStops,1);
    assert.strictEqual(enabled.KFX_START,true);assert.strictEqual(enabled.KFX_EXPORT,true);
    const pending=clicks.KFX_EXPORT();assert.strictEqual(uploads,1);assert.strictEqual(enabled.KFX_EXPORT,false);
    fields.statusCarSpeed2({speedVehicleCentreOfGravity:7680});timer();assert.strictEqual(cancels,0);
    finishUpload('url');await pending;assert.strictEqual(qrShows,1);assert.strictEqual(cancels,0);
    clicks.KFX_USB();assert.strictEqual(uploads,1);
    clicks.KFX_SCAN();assert.strictEqual(scans,2);
    clicks.KFX_START();assert.strictEqual(starts,2);
    clicks.KFX_STOP();
    assert.strictEqual(enabled.KFX_UDS,false);
    clicks.KFX_UDS();assert.strictEqual(probes,0);
    fields.statusCarSpeed2({speedVehicleCentreOfGravity:0});
    assert.strictEqual(enabled.KFX_UDS,false);
    fields.VehicleCondition({statusConditionVehicle:'PRUEFEN_ANALYSE_DIAGNOSE'});
    assert.strictEqual(enabled.KFX_UDS,true);
    const probe=clicks.KFX_UDS();assert.strictEqual(probes,1);assert.strictEqual(enabled.KFX_START,false);assert.strictEqual(canStarts,2);assert.strictEqual(canStops,2);
    assert.strictEqual(enabled.KFX_UDS,false);assert.strictEqual(enabled.KFX_EXPORT,false);
    clicks.KFX_UDS();assert.strictEqual(probes,1);
    fields.statusCarSpeed2({speedVehicleCentreOfGravity:64});assert(!probeOpts.live());
    fields.statusCarSpeed2({speedVehicleCentreOfGravity:0});assert(!probeOpts.live());
    finishProbe({reason:'cancelled',positive:1,planned:UDS_PLAN.length});await probe;
    assert.strictEqual(enabled.KFX_EXPORT,true);assert.strictEqual(enabled.KFX_UDS,true);
    assert.strictEqual(enabled.KFX_EXPORT_PREV,true);assert.strictEqual(enabled.KFX_EXPORT_BOTH,true);
    const both=clicks.KFX_EXPORT_BOTH();assert.deepStrictEqual(Array.from(uploadedFile),[rec.previous,rec.file]);assert.strictEqual(enabled.KFX_EXPORT_BOTH,false);finishUpload('url');await both;assert(qrLabel.indexOf('Sensors')>=0&&qrLabel.indexOf('ECU')>=0);
    const previous=clicks.KFX_EXPORT_PREV();assert.strictEqual(uploadedFile,rec.previous);finishUpload('url');await previous;assert(qrLabel.indexOf('Sensors')===0);
    const probe2=clicks.KFX_UDS();assert.strictEqual(probes,2);
    visible('MAIN',false);assert(!probeOpts.live());finishProbe({reason:'cancelled',positive:0,planned:UDS_PLAN.length});await probe2;
    app.emit('shutdown');
    console.log('PASS stationary ECU probe UI, exclusive execution, movement and screen-close cancellation');
    console.log('PASS passenger capture and phone export independent of speed; USB remains stationary-only');
}

function testCanCapture(){
    const entries={'can0':{type:280,operstate:'up'},'can1':{type:280,operstate:'down'},'vcan0':{type:280,operstate:'unknown'},'eth0':{type:1,operstate:'up'}};
    const io={readdirSync(name){assert.strictEqual(name,'/sys/class/net');return Object.keys(entries).concat(['../escape','.', '..']);},readFileSync(name){const parts=name.split('/');return String(entries[parts[4]][parts[5]]);},accessSync(name){if(name!=='/usr/bin/candump')throw Error('missing');}};
    const inv=inventory(io);
    assert.deepStrictEqual(inv.can,['can0','vcan0']);assert.strictEqual(inv.tool,'/usr/bin/candump');assert.strictEqual(inv.interfaces.length,4);
    assert.deepStrictEqual(parseLine('(1234.123456) can0 287#1122334455667788',inv.can),{iface:'can0',timestamp:'1234.123456',id:'287',data:'1122334455667788',fd:false,fdFlags:null});
    assert.deepStrictEqual(parseLine('(1234.123456) vcan0 287##1aaBB',inv.can),{iface:'vcan0',timestamp:'1234.123456',id:'287',data:'AABB',fd:true,fdFlags:'1'});
    for(const line of ['(1.0) can0 288#11','(1.0) can0 00000287#11','(1.0) can0 287#R','(1.0) can2 287#11','(1.0) can0 287#1','(1.0) can0 287#112233445566778899'])assert.strictEqual(parseLine(line,inv.can),null);
    const meta=[],events=[];let t=1000,killed=0,launched=0;
    const rec={active:true,meta:(kind,value)=>meta.push({kind,value}),event:(...args)=>events.push(args)};
    function fakeSpawn(bin,args,opts){
        launched++;assert.strictEqual(bin,inv.tool);assert.deepStrictEqual(args,['-L','-n',String(MAX_CAPTURED),'can0,'+FILTER,'vcan0,'+FILTER]);assert.strictEqual(opts.shell,false);
        const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=sig=>{assert.strictEqual(sig,'SIGTERM');killed++;};return child;
    }
    let child;const opts={inventory:()=>inv,now:()=>t,spawn:(...args)=>(child=fakeSpawn(...args))};
    const capture=startCanCapture(rec,opts);
    const line='(1.0) can0 287#1122\n';
    child.stdout.emit('data',line.slice(0,8));child.stdout.emit('data',line.slice(8)+line+'(1.0) can0 288#2233\n');
    assert.strictEqual(events.length,1);
    assert.deepStrictEqual(events[0],['socketcan','0x287',{timestamp:'1.0',data:'1122',fd:false,fdFlags:null},true,'can0','candump']);
    t+=PERIOD_MS;child.stdout.emit('data',line);assert.strictEqual(events.length,2);
    capture.stop();capture.stop();assert.strictEqual(killed,1);
    child.stdout.emit('data',line);assert.strictEqual(events.length,2);
    assert.deepStrictEqual(meta.find(x=>x.kind==='can_summary').value,{reason:'manual_stop',seen:3,written:2,skipped:1});
    events.length=0;const limit=startCanCapture(rec,opts);
    for(let i=0;i<MAX_RECORDED+1;i++){t+=PERIOD_MS;child.stdout.emit('data',line);}
    assert.strictEqual(events.length,MAX_RECORDED);assert.strictEqual(killed,2);limit.stop();
    startCanCapture(rec,Object.assign({},opts,{inventory:()=>Object.assign({},inv,{can:[]})})).stop();
    startCanCapture(rec,Object.assign({},opts,{inventory:()=>Object.assign({},inv,{tool:null})})).stop();
    assert.strictEqual(launched,2);assert(meta.some(x=>x.kind==='can_status'&&x.value.state==='no_socketcan_interface'));assert(meta.some(x=>x.kind==='can_status'&&x.value.state==='candump_unavailable'));
    assert.strictEqual(FILTER,'287:C00007FF');
    console.log('PASS passive CAN inventory, exact standard frame filter, bounded sampling and process shutdown');
}

async function testDiagnostics(){
    const iface='de.bmw.infotainment.fasus.FASuS', field='statusNextSpeedLimitRecognition';
    assert.deepStrictEqual(instancesFor(null,iface),['1']);
    assert.deepStrictEqual(instancesFor({instances:{}},iface),[]);
    assert.deepStrictEqual(instancesFor({instances:{[iface]:['X','3','1','2']}},iface),['1','2','3']);
    assert.deepStrictEqual(instancesFor({instances:{}},'de.bmw.dass.GapVehicleAhead'),['1']);
    let now=1000, fail=false, calls=0, finish;
    const meta=[], events=[];
    const rec={active:true,meta:(kind,value)=>meta.push({kind,value}),event:(...args)=>events.push(args)};
    const diagnostics=new Diagnostics(rec,{loadConfig:()=>({fields:{[field]:{getter:{id:1},notifier:{id:2}}}})},()=>now);
    const sub={available:false,proxy:{getValue(f,timeout){assert.strictEqual(f,field);assert.strictEqual(timeout,3000);calls++;return fail?Promise.reject(Error('getter failed')):Promise.resolve({nextClassLimitSpeed:50});}}};
    diagnostics.add(iface,'Main_Instance',sub);
    assert.strictEqual(meta[0].value.fields[field].getter,true);
    assert.strictEqual(meta[0].value.fields.statusRoadSignConfigStatus.present,false);
    await diagnostics.tick();assert.strictEqual(calls,0);
    sub.available=true;
    await diagnostics.tick();assert.strictEqual(calls,1);
    assert(meta.some(x=>x.kind==='availability'&&x.value.available));
    assert(meta.some(x=>x.kind==='get_result'&&x.value.ok));
    assert.deepStrictEqual(events[0],[iface,field,{nextClassLimitSpeed:50},true,'Main_Instance','get']);
    now+=POLL_MS-1;await diagnostics.tick();assert.strictEqual(calls,1);
    now++;fail=true;await diagnostics.tick();assert.strictEqual(calls,2);
    assert(meta.some(x=>x.kind==='get_result'&&!x.value.ok&&x.value.error==='getter failed'));
    assert.deepStrictEqual(meta[0].value.fields[field].configKeys,['getter','notifier']);
    now+=POLL_MS;await diagnostics.tick();assert.strictEqual(calls,2);
    now+=RETRY_MS-POLL_MS;sub.proxy.getValue=()=>new Promise(resolve=>{finish=resolve;});
    const pending=diagnostics.tick();await Promise.resolve();assert(finish);
    const metaCount=meta.length;
    diagnostics.stop();finish(99);await pending;
    assert.strictEqual(meta.length,metaCount);assert.strictEqual(events.length,1);
    const order=[];
    const d2=new Diagnostics(rec,{loadConfig:()=>({fields:{codingData:{getter:{id:5}},functionalLibraryData:{getter:{id:6}},[field]:{getter:{id:7}}}})},()=>now);
    const proxy={available:true,proxy:{getValue(f){order.push(f);return Promise.resolve({enabled:true});}}};
    d2.add(iface,'1',proxy);
    d2.add('de.bmw.infotainment.displaydataserver.DisplayDataServer','1',proxy);
    await d2.tick();
    assert.deepStrictEqual(order,['codingData']);
    d2.stop();
    console.log('PASS catalog instances, late availability, bounded read-only GETs, errors and cancellation');
}

async function testUdsProbe(){
    const d374=UDS_PLAN.find(p=>p.did===0xD374);
    const d807=UDS_PLAN.find(p=>p.did===0xD807);
    const d6bc=UDS_PLAN.find(p=>p.did===0xD6BC);
    assert.strictEqual(decode(d374,[0x62,0xD3,0x74,3,0,1,2,4]).decoded.SLI.label,'Operational');
    assert.strictEqual(decode(d374,[0x62,0xD3,0x74,0,3,0,0,0]).decoded.SLI.label,'Off');
    assert.strictEqual(decode(d374,[0x62,0xD3,0x74,0,0]).status,'unexpected_length');
    assert.strictEqual(decode(d374,[0x62,0xD3,0x75,0,0,0,0,0]).status,'unexpected_response');
    assert.strictEqual(decode(d374,[0x7F,0x22,0x31]).nrc,'31');
    assert.strictEqual(decode(d807,[0x62,0xD8,0x07,1]).decoded.variant.label,'MID');
    assert.strictEqual(decode(d807,[0x62,0xD8,0x07,9]).decoded.variant.label,'Unknown');
    assert.strictEqual(decode(d6bc,[0x62,0xD6,0xBC,1,255]).decoded.progressPercent,null);
    assert.strictEqual(decode(d374,null).status,'timeout');
    const read=(did,payload)=>decode(UDS_PLAN.find(p=>p.did===did),[0x62,did>>8,did&255].concat(payload));
    const ufm=read(0x40A2,[0,1,0xB4,0x87,0,0,0,0,0,0,0,0,0,0,0,0,0x37,8,0x91,0,1,0,0,0,0]).decoded;
    assert.deepStrictEqual(ufm.softwareVersion,[0x37,8,0x91]);
    assert.strictEqual(ufm.lastExecutionDurationRaw,0x1B487);
    assert.strictEqual(ufm.inputDataValidity.label,'Valid');
    assert.strictEqual(ufm.codingDataReceived.label,'False');
    assert.strictEqual(ufm.codingDataValid.label,'False');
    assert.strictEqual(read(0x40A4,[255,255,255,255,0,1,0x71,0x44,0,0,0,0,0,0,0,0,0x37,8,0x91,0,1,0,0,0,0]).decoded.lastExecutionDurationRaw,0xFFFFFFFF);
    assert.strictEqual(read(0x40A5,Array(24).fill(0)).status,'unexpected_length');
    assert.strictEqual(read(0x406B,[1]).decoded.execution.label,'Activated');
    assert.strictEqual(read(0x4119,[2]).decoded.eyeQState.label,'Vision');
    assert.strictEqual(read(0x4119,[19]).decoded.eyeQState.label,'Unknown');
    assert.deepStrictEqual(read(0x41F3,[1,1,1,0x12,0x34]).decoded,{mcuInit:{raw:1,label:'Complete'},eyeQInit:{raw:1,label:'Complete'},targetBootMode:{raw:1,label:'VISION'},targetManualExposureRaw:0x1234});
    assert.strictEqual(read(0x4202,[0,5]).decoded.aurixState.label,'OPERATIONAL');
    assert.deepStrictEqual(read(0x1802,[3,0,5]).decoded.ports,[{port:0,linkUp:true},{port:1,linkUp:false},{port:2,linkUp:true}]);
    assert.strictEqual(read(0x1802,[17,0,5]).decoded.ports,null);
    assert.strictEqual(read(0x1802,[1,1]).status,'unexpected_length');
    assert.deepStrictEqual(read(0x6FFD,[0x12,0x34,255,255,255,255]).decoded,{bytesPerSecondRaw:0x1234,totalBytesRaw:0xFFFFFFFF});
    assert.strictEqual(read(0xF101,[]).status,'unexpected_length');
    assert.strictEqual(read(0xF101,[1,2,3]).raw,'62 F1 01 01 02 03');
    assert.strictEqual(read(0xF101,Array(4093).fill(0)).status,'unexpected_length');
    const dtc=UDS_PLAN.find(p=>p.sid===0x19);
    assert.deepStrictEqual(decode(dtc,[0x59,2,0xFF,2,0x5D,4,8,0x12,0x34,0x56,4]).decoded,{availabilityMask:255,dtcs:[{code:'025D04',statusRaw:8,description:'Internal SWT check failed'},{code:'123456',statusRaw:4,description:null}]});
    assert.deepStrictEqual(decode(dtc,[0x59,2,0xFF]).decoded.dtcs,[]);
    assert.strictEqual(decode(dtc,[0x59,2,0xFF,1]).status,'unexpected_length');
    assert.strictEqual(decode(dtc,[0x59,3,0xFF]).status,'unexpected_response');
    assert.strictEqual(decode(dtc,[0x7F,0x19,0x31]).nrc,'31');

    const req={sourceAddress:0xF2,targetAddress:TARGET,serviceID:0x22,subroutineID:0,udsDataLength:2,udsData:Buffer.from([0xD3,0x74]),deadlockTime:0};
    assert(allowedRequest('sendTasuRequest',req));
    for(const sid of [0x10,0x11,0x14,0x19,0x27,0x2E,0x2F,0x31,0x34,0x3E])assert(!allowedRequest('sendTasuRequest',Object.assign({},req,{serviceID:sid})));
    for(const did of [0xD3A9,0xD3AB,0xE47B,0x4001,0xF013,0xFFFF])assert(!allowedRequest('sendTasuRequest',Object.assign({},req,{udsData:Buffer.from([did>>8,did&255])})));
    assert(!allowedRequest('sendTasuRequest',Object.assign({},req,{targetAddress:0xDF})));
    const dtcReq=Object.assign({},req,{serviceID:0x19,udsData:Buffer.from([2,0x0C])});
    assert(allowedRequest('sendTasuRequest',dtcReq));
    for(const data of [[2,0xFF],[1,0x0C],[4,0x0C],[0x82,0x0C]])assert(!allowedRequest('sendTasuRequest',Object.assign({},dtcReq,{udsData:Buffer.from(data)})));
    assert(!allowedRequest('sendTasuRequest',Object.assign({},dtcReq,{targetAddress:0xDF})));
    assert(!allowedRequest('setValue',req));
    assert(!allowedRequest('sendTasuRequest',Object.assign({},req,{udsData:Buffer.from([0xD3,0x74,0xD8,7]),udsDataLength:4})));
    const block=guardedSignals({call(){throw Error('must not send');}},()=>false);
    assert.throws(()=>block.call({},'sendTasuRequest',req,1000),/blocked/);
    const log={info(){},warn(){}};
    async function exercise(mode){
        let receive,live=true,shutdowns=0;
        const calls=[],records=[];
        const proxy={shutdown(){shutdowns++;return Promise.resolve();}};
        const signals={
            proxy(iface,instance){assert.strictEqual(iface,IFACE);assert.strictEqual(instance,INSTANCE);return Promise.resolve(proxy);},
            on(p,name,cb){assert.strictEqual(name,'sendTasuResponse');receive=cb;return Promise.resolve();},
            onAvailable(p,cb){cb(mode!=='unavailable');return Promise.resolve();},
            call(p,method,args,timeout){
                assert(allowedRequest(method,args));assert.strictEqual(timeout,OPTIONS.callTimeoutMs);
                const did=args.udsData[0]*256+args.udsData[1];
                calls.push(args.serviceID===0x19?'19 02 0C':did);
                if(mode==='busy')return Promise.resolve({TasuErrorEnum:'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED'});
                const item=UDS_PLAN.find(p=>service(p)===args.serviceID&&requestData(p).every((v,i)=>v===args.udsData[i]));
                assert(item);
                let payload=args.serviceID===0x19?[0x59,2,0xFF]:[0x62,did>>8,did&255].concat(Array(item.length||item.minLength).fill(0));
                if(did===0xD374)payload=[0x62,0xD3,0x74,0,3,0,4,0];
                if(mode==='nrc'&&did===0xD374)payload=[0x7F,0x22,0x31];
                if(mode==='reject'&&did===0xD374)payload=[0x7F,0x22,0x21];
                if(mode==='cancel')live=false;
                const header=Array(9).fill(0);header[6]=TARGET;
                if(args.serviceID===0x19)receive({errorCode:'NO_ERROR',udsResponse:Buffer.from(header.concat([0x59,3,0xFF]))});
                receive({errorCode:'NO_ERROR',udsResponse:Buffer.from(header.concat(payload))});
                return Promise.resolve({TasuErrorEnum:'NO_ERROR'});
            }
        };
        const summary=await runProbe({signals,log,live:()=>live,record:(kind,value)=>records.push({kind,value}),pause:()=>Promise.resolve(),makeDiag:(s,l)=>new Diag(s,l)});
        assert.strictEqual(shutdowns,1);
        return {summary,calls,records};
    }
    const good=await exercise('good');assert.deepStrictEqual(good.calls,UDS_PLAN.map(p=>p.did===undefined?'19 02 0C':p.did));assert.strictEqual(good.summary.positive,UDS_PLAN.length);assert.strictEqual(good.summary.SLI.label,'Off');
    assert(good.records.some(r=>r.kind==='uds_result'&&r.value.did==='D374'&&r.value.raw==='62 D3 74 00 03 00 04 00'));
    assert(good.records.some(r=>r.kind==='uds_result'&&r.value.service==='19'&&r.value.raw==='59 02 FF'));
    const nrc=await exercise('nrc');assert.strictEqual(nrc.calls.length,UDS_PLAN.length);assert.strictEqual(nrc.summary.positive,UDS_PLAN.length-1);
    const reject=await exercise('reject');assert.strictEqual(reject.calls.length,2);assert.strictEqual(reject.summary.reason,'negative response 21');
    const busy=await exercise('busy');assert.strictEqual(busy.calls.length,1);assert.strictEqual(busy.summary.reason,'transport error');
    const unavailable=await exercise('unavailable');assert.strictEqual(unavailable.calls.length,0);assert.strictEqual(unavailable.summary.reason,'provider unavailable');
    const cancel=await exercise('cancel');assert.strictEqual(cancel.calls.length,1);assert.strictEqual(cancel.summary.reason,'cancelled');
    let timeoutCalls=0;
    const timeout=await runProbe({
        signals:{},log,live:()=>true,record(){},pause:()=>Promise.resolve(),
        makeDiag:()=>({p:{shutdown(){}},available:true,init:async()=>{},physical:async()=>{timeoutCalls++;return null;}})
    });
    assert.strictEqual(timeoutCalls,1);assert.strictEqual(timeout.reason,'timeout');
    assert.deepStrictEqual(spec.signals[IFACE]._methods,['sendTasuRequest']);
    assert.deepStrictEqual(spec.signals[IFACE]._broadcasts,['sendTasuResponse']);
    console.log('PASS explicit UDS allowlist, response decode, exact lengths, one-shot sequence, no retries, cancellation and proxy shutdown');
}

async function run(){
    testCanCapture();
    await testCaptureControls();
    await testDiagnostics();
    await testUdsProbe();
    const sample={instanceIDs:{'de.bmw.infotainment.fasus.FASuS':{'Main_Instance':16,'1':1}},interfaces:{'de.bmw.Test':{fields:{status:{dataRef:'outer',getter:{id:1},notifier:{}},unrelated:{dataRef:'plain',getter:{id:2}}}},'de.bmw.dass.GapVehicleAhead':{fields:{data:{dataRef:'plain',notifier:{}}}},'other.Service':{fields:{speedLimit:{notifier:{}}}}},datatypes:{outer:{type:'struct',members:[{name:'item',dataRef:'nested'}]},nested:{type:'struct',members:[{name:'trafficSignSpeedLimit',dataRef:'plain'}]},plain:{type:'uint'}}};
    const file=path.join(dir,'catalog.json');fs.writeFileSync(file,JSON.stringify(sample));
    const cat=scan(file);assert.strictEqual(cat.inventory.length,3);assert.strictEqual(cat.matches.length,2);assert.deepStrictEqual(cat.instances['de.bmw.infotainment.fasus.FASuS'],['1','Main_Instance']);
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
    assert.strictEqual(PLAN['de.bmw.infotainment.displaydataserver.DisplayDataServer'].codingData,'r');
    assert(rec.start(cat,[]));rec.event('x','y',{long:'x'.repeat(10000)});assert(!rec.active);assert(fs.readFileSync(rec.previous).equals(original));
    const bytes=Buffer.from('test-private-recording'),key=crypto.randomBytes(32),iv=crypto.randomBytes(12),cipher=seal(bytes,key,iv);
    function unseal(buf,k){assert.strictEqual(buf.slice(0,4).toString(),'KFX1');const d=crypto.createDecipheriv('aes-256-gcm',k,buf.slice(4,16));d.setAuthTag(buf.slice(16,32));return Buffer.concat([d.update(buf.slice(32)),d.final()]);}
    assert(unseal(cipher,key).equals(bytes));
    const altered=Buffer.from(cipher);altered[altered.length-1]^=1;assert.throws(()=>unseal(altered,key));
    assert.strictEqual(attachmentId('https://ntfy.sh/file/Abc_123.bin'),'Abc_123.bin');assert.throws(()=>attachmentId('https://evil.example/file/a.bin'));
    let sent;
    const transport={request(options,cb){assert.strictEqual(options.hostname,'ntfy.sh');assert.strictEqual(options.method,'PUT');assert(options.path.indexOf('/bmw_kfx_')===0);const req=new EventEmitter();req.destroy=()=>{};req.end=body=>{sent=body;const res=new EventEmitter();res.statusCode=200;cb(res);res.emit('data',Buffer.from(JSON.stringify({attachment:{url:'https://ntfy.sh/file/Abc_123.bin'}})));res.emit('end');};return req;}};
    const url=await upload(rec.previous,transport);assert(/^https:\/\/seampl\.github\.io\/idrive7-custom-apps\/kafas\.html\?request=[a-f0-9]{16}#id=Abc_123\.bin&k=/.test(url));
    const exportKey=Buffer.from(url.split('&k=')[1],'hex');
    assert(require('zlib').gunzipSync(unseal(sent,exportKey)).equals(original));assert(sent.indexOf(Buffer.from('trafficSignSpeedLimit'))===-1);
    assert.strictEqual(recordingInfo(rec.previous).mode,'Sensors');
    assert.strictEqual(recordingInfo(file),null);
    const latest=fs.readFileSync(rec.file);
    const bundle=await upload([rec.previous,rec.file],transport);
    assert.notStrictEqual(url.split('#')[0],bundle.split('#')[0]);
    const combined=unseal(sent,Buffer.from(bundle.split('&k=')[1],'hex'));
    assert(require('zlib').gunzipSync(combined).equals(Buffer.concat([original,latest])));
    assert.throws(()=>readPayload([rec.previous,rec.previous]),/selection/);
    const large=crypto.randomBytes(4000000);fs.writeFileSync(file,large);
    const parts=[],progress=[];
    const multipart={request(options,cb){const req=new EventEmitter();req.destroy=()=>{};req.end=body=>{assert(body.length<=PART_LIMIT);parts.push(body);const res=new EventEmitter();res.statusCode=200;cb(res);res.emit('data',Buffer.from(JSON.stringify({attachment:{url:'https://ntfy.sh/file/Part'+parts.length+'.bin'}})));res.emit('end');};return req;}};
    const tooBig=path.join(dir,'tooBig');fs.writeFileSync(tooBig,Buffer.alloc(300000));assert.throws(()=>readPayload([file,tooBig]),/exceed/);
    const multi=await upload(file,multipart,null,p=>progress.push(p));assert.strictEqual(parts.length,3);assert.strictEqual(progress.length,3);
    assert(multi.indexOf('Part1.bin%2CPart2.bin%2CPart3.bin')>=0);
    assert(unseal(Buffer.concat(parts),Buffer.from(multi.split('&k=')[1],'hex')).equals(large));
    assert(fs.readFileSync(file).equals(large));
    Object.keys(spec.signals).forEach(i=>Object.keys(spec.signals[i]).forEach(f=>{if(f[0]!=='_')assert(/^[rs]+$/.test(spec.signals[i][f]));}));
    assert.strictEqual(spec.autostart,false);
    assert(/^[A-Z0-9]{4}$/.test(spec.loggingId), 'Invalid BMW loggingId');
    assert.strictEqual(spec.loggingId,'OAKF');
    assert.strictEqual(rows[0].appVersion,spec.version);
    assert(rec.start(cat,[]));
    rec.event('x','field',{value:1},false,'1');
    rec.event('x','field',{value:1},false,'Main_Instance');
    rec.stop('test');
    const instanceRows=fs.readFileSync(rec.file,'utf8').trim().split('\n').map(JSON.parse);
    assert.strictEqual(instanceRows[1].instance,'1');
    assert.strictEqual(instanceRows[2].instance,'Main_Instance');
    assert(instanceRows[3].fields['x.field@Main_Instance']);
    console.log('PASS KAFAS nested signal inventory, bounded JSONL, private encryption and upload response');
}
run().then(()=>{clean();fs.rmdirSync(dir);},e=>{clean();fs.rmdirSync(dir);console.error(e);process.exitCode=1;});
