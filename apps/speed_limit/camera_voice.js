'use strict';
const fs=require('fs'),path=require('path'),zlib=require('zlib');
const {clip,wav}=require('./audio_test_tone');
const VOLUMES=Object.freeze([25,50,75,100]);
const MODES=Object.freeze(['off','beep','voice']);
const VOICES=Object.freeze(['speed_camera','possible_control','average_speed','red_light','police']);
const LABELS=Object.freeze(['Speed camera','Possible control','Average speed','Red light','Police (future live)']);
const SAMPLES=Object.freeze({speed_camera:43009,possible_control:68812,average_speed:55566,red_light:40792,police:32840});
function volume(v){const n=Number(v);return VOLUMES.indexOf(n)>=0?n:75;}
function mode(settings){return settings.get('cameraSound')!==true?'off':settings.get('cameraSoundType')==='beep'?'beep':'voice';}
function voiceFor(camera){
    if(camera.potential)return 'possible_control';
    if(camera.kind==='FeuRouge')return 'red_light';
    if(['Troncon','TronconDebut','TronconFin'].indexOf(camera.kind)>=0)return 'average_speed';
    return 'speed_camera';
}
function voiceSample(name,level){
    if(VOICES.indexOf(name)<0)throw Error('Unknown voice clip');
    const raw=zlib.inflateSync(fs.readFileSync(path.join(__dirname,'voice_'+name+'.pcmgz')));
    if(raw.length!==SAMPLES[name]*2)throw Error('Invalid voice clip length');
    const rate=44100,lead=Math.round(rate*.9),tail=Math.round(rate*.2),n=lead+SAMPLES[name]*2+tail;
    const b=Buffer.alloc(44+n*4);
    b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
    b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*4,28);
    b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*4,40);
    const gain=volume(level)/100;
    for(let i=0;i<SAMPLES[name];i++){
        const a=raw.readInt16LE(i*2),next=i+1<SAMPLES[name]?raw.readInt16LE(i*2+2):a;
        const p=44+(lead+2*i)*4,v=Math.round(a*gain),mid=Math.round((a+next)*gain/2);
        b.writeInt16LE(v,p);b.writeInt16LE(v,p+2);b.writeInt16LE(mid,p+4);b.writeInt16LE(mid,p+6);
    }
    return {buffer:b,format:'wav',durationMs:Math.ceil(n*1000/rate),label:name};
}
function beepSample(level,format){
    if(volume(level)===100&&format==='mp3')return null;
    const b=wav(),gain=volume(level)/100;
    for(let i=44;i<b.length;i+=2)b.writeInt16LE(Math.round(b.readInt16LE(i)*gain),i);
    return {buffer:b,format:'wav',durationMs:3000,label:'beep'};
}
module.exports={VOLUMES,MODES,VOICES,LABELS,SAMPLES,volume,mode,voiceFor,voiceSample,beepSample};
