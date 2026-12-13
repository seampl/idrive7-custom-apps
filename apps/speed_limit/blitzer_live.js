'use strict';
const https=require('https');
const {merc,groundScale}=require('./limitpack');
const {cameraRange}=require('./cameras');
const TYPES=Object.freeze({'1':'Mobile','2':'FeuRouge','4':'Police','5':'Police','7':'Mobile','11':'FeuRouge','12':'Troncon','ts':'Trailer'});
const MAX_AGE=90*60000,CACHE_MS=120000,INTERVAL=60000,MAX_BYTES=262144;
function berlinTime(value){
    const m=typeof value==='string'&&/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
    if(!m)return null;
    const a=m.slice(1).map(Number),y=a[0],mo=a[1],d=a[2],h=a[3],mi=a[4],s=a[5],local=Date.UTC(y,mo-1,d,h,mi,s);
    const date=new Date(local);
    if(y<2000||y>2100||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d||h>23||mi>59||s>59)return null;
    const lastSunday=month=>31-new Date(Date.UTC(y,month,31)).getUTCDay();
    const start=Date.UTC(y,2,lastSunday(2),2),end=Date.UTC(y,9,lastSunday(9),3);
    if(local>=start&&local<start+3600000)return null;
    return local-(local>=start+3600000&&local<end?2:1)*3600000;
}
function fresh(at,now){return Number.isFinite(at)&&at<=now+120000&&now-at<=MAX_AGE;}
function bounds(fix){
    if(!fix||!Number.isFinite(fix.lat)||!Number.isFinite(fix.lon)||Math.abs(fix.lat)>80||Math.abs(fix.lon)>179)return null;
    const lat=Math.round(fix.lat*100)/100,lon=Math.round(fix.lon*100)/100;
    const dlat=5000/111320,dlon=dlat/Math.cos(lat*Math.PI/180);
    return [lat-dlat,lon-dlon,lat+dlat,lon+dlon].map(n=>Number(n.toFixed(4)));
}
function parseReply(body,box,now){
    if(!body||typeof body!=='object'||!Object.prototype.hasOwnProperty.call(body,'pois')||(body.pois!==null&&!Array.isArray(body.pois)))throw Error('Invalid response');
    const rows=body.pois||[];
    if(rows.length>500)throw Error('Too many markers');
    const seen=new Set(),out=[];
    for(const row of rows){
        if(!row||!Object.prototype.hasOwnProperty.call(TYPES,String(row.type)))continue;
        const id=typeof row.id==='string'||Number.isSafeInteger(row.id)?String(row.id):'';
        if(!id||id.length>80||seen.has(id))continue;
        const lat=row.lat,lng=row.lng;
        if(!Number.isFinite(lat)||!Number.isFinite(lng)||lat<box[0]||lat>box[2]||lng<box[1]||lng>box[3])continue;
        const confirm=berlinTime(row.confirm_date),created=berlinTime(row.create_date);
        const at=confirm===null?created:confirm;
        if(!fresh(at,now))continue;
        const xy=merc(lat,lng),kind=TYPES[String(row.type)];
        seen.add(id);
        out.push({id,x:xy[0],y:xy[1],at,source:'Blitzer',kind,potential:kind==='Police',live:true,ms:Number.isInteger(row.vmax)&&row.vmax>=5&&row.vmax<=160?row.vmax:0});
    }
    return out;
}
function ahead(records,fix,heading,range,now){
    if(!fix||!Number.isFinite(fix.x)||!Number.isFinite(fix.y)||!Number.isFinite(heading))return null;
    const gs=groundScale(fix.y),a=heading*Math.PI/180,hx=Math.sin(a),hy=Math.cos(a),r=cameraRange(range);
    let best=null;
    for(const c of records){
        if(!fresh(c.at,now))continue;
        const dx=(c.x-fix.x)*gs,dy=(c.y-fix.y)*gs,dist=dx*hx+dy*hy;
        if(dist<0||dist>r||Math.abs(dx*hy-dy*hx)>30)continue;
        if(!best||dist<best.dist)best=Object.assign({},c,{dist});
    }
    return best;
}
function mergeCamera(offline,online){
    if(!offline)return online;
    if(!online)return offline;
    const near=Number.isFinite(offline.x)&&Number.isFinite(offline.y)&&Math.hypot(offline.x-online.x,offline.y-online.y)*groundScale(online.y)<=50;
    if(near)return offline.potential&&!online.potential?online:offline;
    return online.dist<offline.dist?online:offline;
}
class Blitzer {
    constructor(log,request){
        this.log=log;this.request=request||https.request;this.generation=0;this.pending=null;this.records=[];this.at=0;this.next=0;this.status='Off';this.blocked=false;this.enabled=false;
    }
    enable(){
        if(this.enabled)return;
        this.enabled=true;this.status='Ready';this.next=0;this.blocked=false;
    }
    stop(){
        this.generation++;
        if(this.pending){this.pending.abort();this.pending=null;}
        this.enabled=false;this.blocked=false;this.records=[];this.at=0;this.next=0;this.status='Off';
    }
    tick(fix,speed,now){
        if(!this.enabled||this.blocked||this.pending||now<this.next||!Number.isFinite(speed)||speed<2||!fix||!Number.isFinite(fix.age)||fix.age>2500)return;
        const box=bounds(fix);if(!box)return;
        const gen=this.generation,query='/karte/api/markers?type=1,2,4,5,7,11,12,ts&box='+box.join(',')+'&z=18';
        this.next=now+INTERVAL;this.status='Requesting';
        let req,timer,done=false;
        const finish=(status,records,delay,block)=>{
            if(done)return;done=true;clearTimeout(timer);
            if(gen!==this.generation)return;
            this.pending=null;this.status=status;this.blocked=!!block;
            this.next=Math.max(this.next,Date.now()+(delay||0));
            if(records){this.records=records;this.at=Date.now();}
            else{this.records=[];this.at=0;}
            this.log.info('Blitzer: '+status+(records?' / '+records.length+' reports':''));
        };
        try{
            req=this.request({hostname:'www.blitzer.de',port:443,path:query,method:'GET',agent:false,headers:{accept:'application/json','user-agent':'SpeedLimit-MGU/1.0.44'}},res=>{
                if(done||gen!==this.generation){res.resume();return;}
                if(res.statusCode!==200){
                    res.resume();
                    const denied=[401,403].indexOf(res.statusCode)>=0;
                    finish('HTTP '+res.statusCode,null,res.statusCode===429?900000:120000,denied);return;
                }
                const chunks=[];let size=0;
                res.on('data',chunk=>{
                    size+=chunk.length;
                    if(size>MAX_BYTES){finish('Response too large',null,300000);req.abort();return;}
                    chunks.push(chunk);
                });
                res.on('error',()=>finish('Response error',null,120000));
                res.on('end',()=>{
                    if(done)return;
                    try{finish('OK',parseReply(JSON.parse(Buffer.concat(chunks).toString('utf8')),box,Date.now()));}
                    catch(e){finish('Invalid response',null,120000);}
                });
            });
            this.pending=req;
            req.on('error',e=>finish('Network: '+(e&&/^[A-Z0-9_]+$/.test(e.code||'')?e.code:'ERROR'),null,120000));
            timer=setTimeout(()=>{finish('Timeout',null,120000);req.abort();},8000);
            req.end();
        }catch(e){finish('Network error',null,120000);}
    }
    ahead(fix,heading,range,now){
        if(!this.enabled||!this.at||now<this.at||now-this.at>CACHE_MS)return null;
        return ahead(this.records,fix,heading,range,now);
    }
    text(now){
        if(!this.enabled)return 'Off';
        if(this.status!=='OK')return this.status+(this.blocked?' / blocked':'');
        return now-this.at>CACHE_MS?'Stale':this.records.length+' reports / '+Math.max(0,Math.floor((now-this.at)/1000))+'s ago';
    }
}
module.exports={Blitzer,berlinTime,bounds,parseReply,ahead,mergeCamera};
