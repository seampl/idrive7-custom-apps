'use strict';

const TARGET = 0x5D;
const IFACE = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const INSTANCE = 'SystemFunctionsInternalTasuInst1';
const PLAN = Object.freeze([
    {did:0xF150, name:'SGBD index', length:3},
    {did:0xD374, name:'KAFAS function status', length:5},
    {did:0xD807, name:'KAFAS variant', length:1},
    {did:0xD6BC, name:'Calibration', length:2},
    {did:0x4046, name:'Mobileye software version', length:16},
    {did:0x4004, name:'Camera failsafe status', length:16},
    {did:0x40A2, name:'Electronic horizon status', length:25},
    {did:0x40A4, name:'SLI condition evaluator status', length:25},
    {did:0xE47A, name:'SLI sign repeat distances (not live limit)', length:6},
    {did:0x406B, name:'Application software execution', length:1},
    {did:0x4119, name:'EyeQ state', length:1},
    {did:0x41F3, name:'EyeQ boot status', length:5},
    {did:0x40A5, name:'Road description legacy constructor status', length:25},
    {did:0x4202, name:'AURIX system state', length:2},
    {sid:0x19, data:Object.freeze([0x02,0x0C]), name:'Pending and confirmed DTCs', minLength:1, maxLength:4093},
    {did:0x1802, name:'Ethernet physical link state', length:3},
    {did:0x6FFD, name:'Ethernet traffic counters', length:6},
    {did:0xF101, name:'Current SVK software inventory', minLength:1, maxLength:4092}
].map(Object.freeze));
const OPTIONS = Object.freeze({maxRetries:0,callTimeoutMs:3000,hardTimeoutMs:7000,pendingTimeoutMs:3000});
const ENABLE = {0:'Operational',1:'Development',2:'Error state',3:'Off',4:'Not available',255:'Invalid'};
const VARIANT = {0:'HIGH',1:'MID',255:'Invalid'};
const CALIBRATION = {1:'OK',2:'SPC running',3:'Temporarily not OK',4:'SPC fallback',5:'Permanent error',255:'Invalid'};
const BOOL = {0:'False',1:'True'};
const UFM_DATA = {0:'Valid',1:'Invalid',2:'Reduced',255:'Invalid value'};
const EYEQ = {0:'Unknown',1:'Pending',3:'Boot',0x85:'Pending DV',0xAA:'DV',0x92:'Pending Vision',2:'Vision',0x82:'Pending SPC',0x22:'SPC',0x81:'Pending SPTAC',0x21:'SPTAC',0x80:'Pending TAC',0x20:'TAC',0xAB:'Pending TAC2',0xAC:'TAC2',0x83:'Pending SFR',0xB0:'SFR',0x89:'Pending SP',0xAE:'SP',0xAF:'Stereo',255:'EyeQ OFF'};
const INIT = {0:'Incomplete',1:'Complete',2:'Error',255:'Invalid'};
const BOOT = {0:'ERROR',1:'VISION',2:'TAC',3:'SPTAC',4:'SPC',5:'DV_APP_BURN',6:'SFR',7:'STEREO',8:'SP',9:'VISION_MANF',10:'SFR_NARROW',11:'SFR_FISHEYE',12:'IDS',255:'Invalid'};
const AURIX = {0:'STANDBY_AURIX_OFF',1:'INIT',2:'WINDSHIELD_HEATING',3:'STARTUP_EYEQ',4:'CALIB_EYEQ',5:'OPERATIONAL',6:'ERROR',7:'TEMPORAL_ERROR',8:'THERMAL_ERROR',9:'VOLTAGE_ERROR',10:'FETRAFLA',11:'DYNO_EOL_FACTORY',12:'SHUTDOWN',13:'CODING',14:'TRWPRODUCTION',15:'UNDEFINED',255:'Invalid'};
const DTC_LABELS = {
    '025D03':'External SWT check condition not fulfilled',
    '025D04':'Internal SWT check failed',
    '025D08':'ECU not coded',
    '025D09':'Coding data transaction error',
    '025D0A':'Invalid coding data signature',
    '025D0B':'Coding data does not match vehicle',
    '025D0D':'Coding data not qualified',
    '800AD0':'Enabling code mismatch'
};
const FAILSAFE = ['dayTime','fullBlockage','partialBlockage','lowSun','sunRay','blurredImage','splashes','foggyLights','halos','smearedSpots','selfGlare','outOfFocus','rain','snow','fog','frozenWindshield'];
const hex = (n,w) => n.toString(16).toUpperCase().padStart(w||2,'0');
const bytes = a => Array.from(a);
const hexBytes = a => bytes(a).map(v=>hex(v)).join(' ');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const byte = v => Number.isInteger(v)&&v>=0&&v<=255;
const label = (table,v) => ({raw:v,label:table[v]===undefined?'Unknown':table[v]});

const service = item => item.sid || 0x22;
const requestData = item => item.data ? item.data.slice() : [item.did>>8,item.did&255];
const word = (d,i) => d[i]*256+d[i+1];
const dword = (d,i) => word(d,i)*65536+word(d,i+2);

function decodeUfm(d) {
    return {
        lastExecutionDurationRaw:dword(d,0),executionCountRaw:dword(d,4),inputFaultCountRaw:dword(d,8),logicFaultCountRaw:dword(d,12),
        softwareVersion:d.slice(16,19),
        calculationError:label(BOOL,d[19]),inputDataReceived:label(BOOL,d[20]),
        inputDataValidity:label(UFM_DATA,d[21]),outputDataValidity:label(UFM_DATA,d[22]),
        codingDataReceived:label(BOOL,d[23]),codingDataValid:label(BOOL,d[24])
    };
}

function decode(item, reply) {
    if (reply == null) return {status:'timeout'};
    const raw=bytes(reply);
    if(!raw.every(byte)) return {status:'malformed'};
    const result={raw:hexBytes(raw)};
    const sid=service(item), data=requestData(item), echo=sid===0x19?data.slice(0,1):data;
    if(raw.length===3&&raw[0]===0x7F&&raw[1]===sid) return Object.assign(result,{status:'negative',nrc:hex(raw[2])});
    if(raw[0]!==sid+0x40||!echo.every((v,i)=>raw[i+1]===v)) return Object.assign(result,{status:'unexpected_response'});
    const d=raw.slice(echo.length+1);
    result.actualLength=d.length;
    if(item.length!==undefined){
        result.expectedLength=item.length;
        if(d.length!==item.length)return Object.assign(result,{status:'unexpected_length'});
    }else{
        result.minLength=item.minLength;result.maxLength=item.maxLength;
        if(d.length<item.minLength||d.length>item.maxLength)return Object.assign(result,{status:'unexpected_length'});
    }
    if(sid===0x19){
        if((d.length-1)%4!==0)return Object.assign(result,{status:'unexpected_length'});
        const dtcs=[];
        for(let i=1;i<d.length;i+=4){
            const code=hexBytes(d.slice(i,i+3)).replace(/ /g,'');
            dtcs.push({code,statusRaw:d[i+3],description:DTC_LABELS[code]||null});
        }
        return Object.assign(result,{status:'positive',decoded:{availabilityMask:d[0],dtcs}});
    }
    result.status='positive';
    if(item.did===0xF150) result.decoded={sgbdIndex:hexBytes(d)};
    if(item.did===0xD374) {
        result.decoded={};
        ['LDW','SLI','CCM','WWA','VFW'].forEach((key,i)=>{result.decoded[key]=label(ENABLE,d[i]);});
    }
    if(item.did===0xD807) result.decoded={variant:label(VARIANT,d[0])};
    if(item.did===0xD6BC) result.decoded={calibration:label(CALIBRATION,d[0]),progressRaw:d[1],progressPercent:d[1]<=100?d[1]:null};
    if(item.did===0x4046) result.decoded={softwareBytes:hexBytes(d),softwareText:d.every(v=>v===0||v===255||(v>=32&&v<=126))?d.filter(v=>v>=32&&v<=126).map(v=>String.fromCharCode(v)).join('').trim():null};
    if(item.did===0x4004) {
        result.decoded={};FAILSAFE.forEach((key,i)=>{result.decoded[key]=d[i];});
    }
    if(item.did===0xE47A) {
        result.decoded={urbanMeters:word(d,0),ruralMeters:word(d,2),motorwayMeters:word(d,4)};
    }
    if([0x40A2,0x40A4,0x40A5].includes(item.did))result.decoded=decodeUfm(d);
    if(item.did===0x406B)result.decoded={execution:label({0:'Deactivated',1:'Activated'},d[0])};
    if(item.did===0x4119)result.decoded={eyeQState:label(EYEQ,d[0])};
    if(item.did===0x41F3)result.decoded={mcuInit:label(INIT,d[0]),eyeQInit:label(INIT,d[1]),targetBootMode:label(BOOT,d[2]),targetManualExposureRaw:word(d,3)};
    if(item.did===0x4202)result.decoded={aurixState:label(AURIX,word(d,0))};
    if(item.did===0x1802){
        const mask=word(d,1);
        result.decoded={portCount:d[0],linkMaskRaw:mask,ports:d[0]<=16?Array.from({length:d[0]},(_,i)=>({port:i,linkUp:!!(mask&(1<<i))})):null};
    }
    if(item.did===0x6FFD)result.decoded={bytesPerSecondRaw:word(d,0),totalBytesRaw:dword(d,2)};
    return result;
}

function allowedRequest(method,args) {
    if(method!=='sendTasuRequest'||!args||args.sourceAddress!==0xF2||args.targetAddress!==TARGET||args.subroutineID!==0||args.udsDataLength!==2||args.deadlockTime!==0) return false;
    const d=args.udsData&&bytes(args.udsData);
    return !!d&&d.length===2&&d.every(byte)&&PLAN.some(p=>service(p)===args.serviceID&&requestData(p).every((v,i)=>v===d[i]));
}

function guardedSignals(signals,live) {
    return {
        proxy(iface,instance) {
            if(iface!==IFACE||instance!==INSTANCE||!live()) throw Error('Probe not permitted');
            return signals.proxy(iface,instance);
        },
        on:(p,name,fn,log)=>signals.on(p,name,fn,log),
        onAvailable:(p,fn)=>signals.onAvailable(p,fn),
        call(p,method,args,timeout) {
            if(!live()||!allowedRequest(method,args)) throw Error('Probe request blocked');
            return signals.call(p,method,args,timeout);
        }
    };
}

async function runProbe(opts) {
    const {signals,log,record,live}=opts;
    const progress=opts.progress||(()=>{});
    const pause=opts.pause||sleep;
    const makeDiag=opts.makeDiag||((s,l)=>{const {Diag}=require('./kit/diag');return new Diag(s,l);});
    const summary={reason:'complete',planned:PLAN.length,attempted:0,positive:0,SLI:null,variant:null,calibration:null};
    const report=(kind,value)=>record(kind,value);
    const diag=makeDiag(guardedSignals(signals,live),log);
    diag.readOnly=true;
    diag.quiet=true;
    diag.busyLog=false;
    const finish=reason=>{summary.reason=reason;return summary;};
    try {
        if(!live())return finish('cancelled');
        progress('Connecting to KAFAS ECU 0x5D');
        await diag.init();
        if(diag.error||!diag.p){report('uds_transport',{status:'unavailable',error:String(diag.error||'No proxy').slice(0,200)});return finish('transport unavailable');}
        for(let i=0;i<12&&!diag.available&&live();i++)await pause(250);
        report('uds_transport',{status:diag.available?'ready':'provider unavailable',ecu:hex(TARGET)});
        if(!live())return finish('cancelled');
        if(!diag.available)return finish('provider unavailable');
        for(const item of PLAN) {
            if(!live())return finish('cancelled');
            if(!diag.available)return finish('provider lost');
            const sid=service(item),data=requestData(item);
            const request=hexBytes([sid].concat(data));
            progress('Read '+request+' - '+item.name);
            const base={ecu:hex(TARGET),service:hex(sid),name:item.name,request};
            if(item.did!==undefined)base.did=hex(item.did,4);
            const accept=sid===0x19?u=>(u[0]===0x59&&u[1]===0x02)||(u[0]===0x7F&&u[1]===0x19):null;
            summary.attempted++;
            let reply;
            try {reply=await diag.physical(TARGET,sid,data,2500,accept,OPTIONS);}
            catch(e){report('uds_result',Object.assign(base,{status:'transport_error',error:String(e&&e.message||e).slice(0,200)}));return finish('transport error');}
            const result=decode(item,reply);
            report('uds_result',Object.assign(base,result));
            if(result.status==='positive') {
                summary.positive++;
                if(item.did===0xD374)summary.SLI=result.decoded.SLI;
                if(item.did===0xD807)summary.variant=result.decoded.variant;
                if(item.did===0xD6BC)summary.calibration=result.decoded.calibration;
            }
            if(!live())return finish('cancelled');
            if(!diag.available)return finish('provider lost');
            if(result.status==='timeout'||result.status==='malformed'||result.status==='unexpected_response')return finish(result.status);
            if(result.status==='negative'&&!['11','31'].includes(result.nrc))return finish('negative response '+result.nrc);
            await pause(750);
        }
        return summary;
    } catch(e) {
        report('uds_transport',{status:'error',error:String(e&&e.message||e).slice(0,200)});
        return finish('transport error');
    } finally {
        if(diag.p&&typeof diag.p.shutdown==='function') {
            try{await Promise.resolve(diag.p.shutdown());}catch(e){report('uds_transport',{status:'shutdown error',error:String(e&&e.message||e).slice(0,200)});}
        }
    }
}

module.exports={TARGET,IFACE,INSTANCE,PLAN,OPTIONS,decode,allowedRequest,guardedSignals,runProbe,service,requestData};
