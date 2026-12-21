'use strict';
const fs=require('fs'), zlib=require('zlib');
const TILE=4096, BASE=100000;
function read(fd,pos,n) {
    const b=Buffer.alloc(n);
    if(fs.readSync(fd,b,0,n,pos)!==n)throw Error('Short PL map');
    return b;
}
function conditional(c) {
    if(!c)return null;
    const time=n=>('0'+Math.floor(n/60)).slice(-2)+':'+('0'+n%60).slice(-2);
    return {limit:c[0]===255?null:c[0],unlimited:c[0]===255,plate:c[1]===5?time(c[2])+'-'+time(c[3]):['','WET','RAIN','SNOW','FOG'][c[1]]};
}
class Poland {
    constructor(file) {
        this.file=file;this.cache=new Map();this.index=new Map();this.fd=null;
        const fd=fs.openSync(file,'r');
        try {
            const h=read(fd,0,12),n=h.readUInt32LE(4),m=h.readUInt32LE(8),size=fs.fstatSync(fd).size;
            if(h.toString('ascii',0,4)!=='PL01'||!n||n>150000||m>65536)throw Error('Invalid PL map');
            this.meta=JSON.parse(read(fd,12,m).toString('utf8'));
            this.conditions=this.meta.conditions.map(conditional);
            const t=read(fd,12+m,n*12);
            let end=12+m+n*12;
            for(let i=0;i<n;i++) {
                const k=t.readUInt32LE(i*12),off=t.readUInt32LE(i*12+4),len=t.readUInt32LE(i*12+8);
                if(off!==end||!len||len>2000000||this.index.has(k))throw Error('PL index');
                this.index.set(k,{off,len});end+=len;
            }
            if(end!==size)throw Error('PL map size');
        } finally {fs.closeSync(fd);}
    }
    close(){this.cache.clear();if(this.fd!==null)fs.closeSync(this.fd);this.fd=null;}
    keys(x,y,r){
        const a=[];
        if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(r)||r<0||r>10000)return a;
        for(let i=Math.floor((x-r)/TILE);i<=Math.floor((x+r)/TILE);i++){
            if(i<0||i>=4096)continue;
            for(let j=Math.floor((y-r)/TILE);j<=Math.floor((y+r)/TILE);j++){
                const k=i+4096*j;if(this.index.has(k))a.push(k);
            }
        }
        return a;
    }
    tile(k){
        if(this.cache.has(k))return this.cache.get(k);
        const t=this.index.get(k);
        if(!t)throw Error('Unknown PL tile');
        if(this.fd===null)this.fd=fs.openSync(this.file,'r');
        const b=zlib.inflateSync(read(this.fd,t.off,t.len)),rows=[];
        const x0=k%4096*TILE,y0=Math.floor(k/4096)*TILE;
        for(let i=0;i<b.length;){
            const way=b.readUInt32LE(i),cls=b[i+4]&15,flags=(b[i+4]>>4)+(b[i+5]<<4),limF=b[i+6],limB=b[i+7],s=b[i+8],n=b[i+9];
            i+=10;
            const cf=s&128?b[i++]:0,cb=s&128?b[i++]:0;
            if(!way||cls>8||n<2||cf>=this.conditions.length||cb>=this.conditions.length||rows.length>=BASE)throw Error('PL geometry');
            let x=x0,y=y0,ax=Infinity,ay=Infinity,bx=-Infinity,by=-Infinity;
            const pts=[];
            for(let j=0;j<n;j++,i+=4){
                x+=b.readInt16LE(i)/2;y+=b.readInt16LE(i+2)/2;
                pts.push(x,y);ax=Math.min(x,ax);ay=Math.min(y,ay);bx=Math.max(x,bx);by=Math.max(y,by);
            }
            rows.push({id:k*BASE+rows.length,way,cls,flags,limF,limB,src:s&15,n,unlimitedF:!!(s&16),unlimitedB:!!(s&32),conditionalF:this.conditions[cf],conditionalB:this.conditions[cb],pts,ax,ay,bx,by});
        }
        if(this.cache.size>=5)this.cache.delete(this.cache.keys().next().value);
        this.cache.set(k,rows);return rows;
    }
    near(x,y,r){
        const ids=[],seen=new Set();
        for(const k of this.keys(x,y,r))for(const p of this.tile(k)){
            if(p.ax>x+r||p.bx<x-r||p.ay>y+r||p.by<y-r)continue;
            const key=[p.way,p.pts[0],p.pts[1],p.pts.length,p.pts[p.pts.length-1]].join('/');
            if(!seen.has(key)){seen.add(key);ids.push(p.id);}
        }
        return ids;
    }
    piece(id){return this.tile(Math.floor(id/BASE))[id%BASE];}
    points(id,p){return (p||this.piece(id)).pts;}
    covers(x,y,r){return this.keys(x,y,r||0).length>0;}
    regionsAt(x,y){return this.covers(x,y,60)?['Polska']:[];}
    regionOf(){return 'Polska';}
    describe(){return 'Polska';}
    camerasFor(){return {n:0,x:[],y:[],dir:[],ms:[]};}
}
module.exports={Poland};
