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
    {did:0xE47A, name:'SLI sign repeat distances (not live limit)', length:6}
].map(Object.freeze));
const OPTIONS = Object.freeze({maxRetries:0,callTimeoutMs:3000,hardTimeoutMs:7000,pendingTimeoutMs:3000});
const ENABLE = {0:'Operational',1:'Development',2:'Error state',3:'Off',4:'Not available',255:'Invalid'};
const VARIANT = {0:'HIGH',1:'MID',255:'Invalid'};
const CALIBRATION = {1:'OK',2:'SPC running',3:'Temporarily not OK',4:'SPC fallback',5:'Permanent error',255:'Invalid'};
const FAILSAFE = ['dayTime','fullBlockage','partialBlockage','lowSun','sunRay','blurredImage','splashes','foggyLights','halos','smearedSpots','selfGlare','outOfFocus','rain','snow','fog','frozenWindshield'];
const hex = (n,w) => n.toString(16).toUpperCase().padStart(w||2,'0');
const bytes = a => Array.from(a);
const hexBytes = a => bytes(a).map(v=>hex(v)).join(' ');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const byte = v => Number.isInteger(v)&&v>=0&&v<=255;
const label = (table,v) => ({raw:v,label:table[v]===undefined?'Unknown':table[v]});

function decode(item, reply) {
    if (reply == null) return {status:'timeout'};
    const raw=bytes(reply);
    if(!raw.every(byte)) return {status:'malformed'};
    const result={raw:hexBytes(raw)};
    if(raw.length===3&&raw[0]===0x7F&&raw[1]===0x22) return Object.assign(result,{status:'negative',nrc:hex(raw[2])});
    if(raw[0]!==0x62||raw[1]!==(item.did>>8)||raw[2]!==(item.did&255)) return Object.assign(result,{status:'unexpected_response'});
    const d=raw.slice(3);
    result.expectedLength=item.length;result.actualLength=d.length;
    if(d.length!==item.length) return Object.assign(result,{status:'unexpected_length'});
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
        const word=i=>d[i]*256+d[i+1];
        result.decoded={urbanMeters:word(0),ruralMeters:word(2),motorwayMeters:word(4)};
    }
    return result;
}

function allowedRequest(method,args) {
    if(method!=='sendTasuRequest'||!args||args.sourceAddress!==0xF2||args.targetAddress!==TARGET||args.serviceID!==0x22||args.subroutineID!==0||args.udsDataLength!==2||args.deadlockTime!==0) return false;
    const d=args.udsData&&bytes(args.udsData);
    return !!d&&d.length===2&&d.every(byte)&&PLAN.some(p=>p.did===(d[0]*256+d[1]));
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
            progress('Read '+hex(item.did,4)+' - '+item.name);
            const data=[item.did>>8,item.did&255];
            const base={ecu:hex(TARGET),did:hex(item.did,4),name:item.name,request:hexBytes([0x22].concat(data))};
            summary.attempted++;
            let reply;
            try {reply=await diag.physical(TARGET,0x22,data,2500,null,OPTIONS);}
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

module.exports={TARGET,IFACE,INSTANCE,PLAN,OPTIONS,decode,allowedRequest,guardedSignals,runProbe};
