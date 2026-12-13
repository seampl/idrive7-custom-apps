'use strict';
const fs = require('fs');
const path = require('path');
const { groundScale } = require('./limitpack');
const { cameraRange } = require('./cameras');

const NAME = 'lufop-cameras.pack';
const MAX_BYTES = 3000000;
const KINDS = ['Fixe','FeuRouge','TronconDebut','TronconFin','Troncon','Tunnel','Unknown','Mobile','ZoneTemporaire','Chantier','Fixe PassageNiveau','Fixe Covoiturage','Poidlourd'];

class CameraPack {
    constructor(buffer) {
        if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > MAX_BYTES || buffer.toString('ascii',0,4) !== 'LFC1') throw Error('Invalid Lufop pack');
        const count=buffer.readUInt32LE(4), size=buffer.readUInt32LE(8);
        if (!count || !size || size>16384 || 12+size+count*12!==buffer.length) throw Error('Invalid Lufop pack length');
        const meta=JSON.parse(buffer.toString('utf8',12,12+size));
        if (!meta || meta.source!=='Lufop.net' || meta.license!=='ODbL-1.0' || meta.recordCount!==count || JSON.stringify(meta.kinds)!==JSON.stringify(KINDS) || !Array.isArray(meta.fileDates) || !meta.fileDates.length || !meta.fileDates.every(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d))) throw Error('Invalid Lufop metadata');
        this.buffer=buffer; this.count=count; this.meta=meta; this.base=12+size; this.fixed=0;
        let prev=-Infinity;
        for(let i=0;i<count;i++){
            const o=this.base+i*12, x=buffer.readInt32LE(o), y=buffer.readInt32LE(o+4), kind=buffer[o+8];
            if(x<prev || Math.abs(x)>200375090 || Math.abs(y)>199718690 || kind>=KINDS.length || buffer[o+10]<65 || buffer[o+10]>90 || buffer[o+11]<65 || buffer[o+11]>90) throw Error('Invalid Lufop record');
            prev=x;if(kind<=5)this.fixed++;
        }
    }
    static open(file) {
        const stat=fs.lstatSync(file);
        if(!stat.isFile() || stat.size>MAX_BYTES)throw Error('Invalid Lufop file');
        return new CameraPack(fs.readFileSync(file));
    }
    lower(x) {
        let lo=0,hi=this.count;
        while(lo<hi){const m=(lo+hi)>>>1;if(this.buffer.readInt32LE(this.base+m*12)<x)lo=m+1;else hi=m;}
        return lo;
    }
    ahead(fix,heading,potential,distance) {
        const range=cameraRange(distance);
        if(!fix || !Number.isFinite(fix.x) || !Number.isFinite(fix.y) || !Number.isFinite(heading))return null;
        const gs=groundScale(fix.y);
        if(gs<=0)return null;
        const r=(range+30)/gs, a=heading*Math.PI/180, hx=Math.sin(a),hy=Math.cos(a);
        const start=this.lower((fix.x-r)*10), end=this.lower((fix.x+r)*10+1);
        let best=null;
        for(let i=start;i<end;i++){
            const o=this.base+i*12, kind=this.buffer[o+8], uncertain=kind>5;
            if(uncertain&&!potential)continue;
            const x=this.buffer.readInt32LE(o)/10, y=this.buffer.readInt32LE(o+4)/10;
            if(Math.abs(y-fix.y)>r)continue;
            const dx=(x-fix.x)*gs,dy=(y-fix.y)*gs,along=dx*hx+dy*hy;
            if(along<0||along>range||Math.abs(dx*hy-dy*hx)>30)continue;
            if(!best || along<best.dist || (along===best.dist && best.potential&&!uncertain))best={x,y,dist:along,ms:this.buffer[o+9],source:'Lufop',kind:KINDS[kind],potential:uncertain,country:this.buffer.toString('ascii',o+10,o+12)};
        }
        return best;
    }
}

class CameraHeading {
    constructor(){this.reset();}
    reset(){this.pos=null;this.heading=null;this.at=0;}
    update(fix,speed,now){
        if(!fix || !Number.isFinite(fix.x) || !Number.isFinite(fix.y) || !Number.isFinite(speed) || speed<2){this.reset();return null;}
        if(!this.pos || now-this.at>5000){this.reset();this.pos={x:fix.x,y:fix.y};this.at=now;}
        if(speed>=6 && Number.isFinite(fix.heading) && fix.heading>=0 && fix.heading<=360){this.heading=fix.heading%360;this.pos={x:fix.x,y:fix.y};this.at=now;return this.heading;}
        const dx=fix.x-this.pos.x,dy=fix.y-this.pos.y;
        if(Math.hypot(dx,dy)*groundScale(fix.y)>=6){this.heading=(Math.atan2(dx,dy)*180/Math.PI+360)%360;this.pos={x:fix.x,y:fix.y};this.at=now;}
        return this.heading;
    }
}

function chooseCamera(osm,lufop){
    if(!osm)return lufop;
    const first=Object.assign({source:'OSM',potential:false},osm);
    if(!lufop || Math.abs(first.dist-lufop.dist)<=50 || first.dist<lufop.dist)return first;
    return lufop;
}

function loadCameraPack(dataDir,appDir){
    const errors=[];
    for(const item of [[dataDir,'USB'],[appDir,'bundled']]){
        try{return {pack:CameraPack.open(path.join(item[0],NAME)),location:item[1],errors};}
        catch(e){if(e.code!=='ENOENT')errors.push(item[1]+': '+String(e.message||e));}
    }
    return {pack:null,location:'not installed',errors};
}

function importUsb(dataDir,mountsFile,root){
    const dir=root||'/media';
    const lines=fs.readFileSync(mountsFile||'/proc/mounts','utf8').split('\n');
    const candidates=[];
    for(const line of lines){
        const field=line.split(' ')[1];
        if(!field)continue;
        const mount=field.replace(/\\([0-7]{3})/g,(m,o)=>String.fromCharCode(parseInt(o,8)));
        if(path.dirname(mount)!==dir)continue;
        const file=path.join(mount,NAME);
        if(candidates.indexOf(file)>=0)continue;
        try{fs.lstatSync(file);candidates.push(file);}catch(e){if(e.code!=='ENOENT')throw e;}
    }
    if(candidates.length!==1)throw Error(candidates.length?'Multiple Lufop packs on USB':'Lufop pack not found on USB');
    const pack=CameraPack.open(candidates[0]), target=path.join(dataDir,NAME), tmp=target+'.tmp';
    try{fs.writeFileSync(tmp,pack.buffer,{mode:0o600,flag:'wx'});fs.renameSync(tmp,target);}
    catch(e){if(e.code!=='EEXIST'){try{fs.unlinkSync(tmp);}catch(_) {}}throw e;}
    return pack;
}

module.exports={CameraPack,CameraHeading,chooseCamera,loadCameraPack,importUsb,NAME,KINDS};
