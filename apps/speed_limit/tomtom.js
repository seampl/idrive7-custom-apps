'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');

function validKey(key) { return typeof key === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(key); }
function distance(a,b) {
    const d = Math.PI / 180, lat = (a.lat+b.lat)*d/2;
    const x = (b.lon-a.lon)*d*Math.cos(lat), y = (b.lat-a.lat)*d;
    return Math.sqrt(x*x+y*y)*6371000;
}
function headingDelta(a,b) {
    return Number.isFinite(a) && Number.isFinite(b) ? Math.abs(((a-b+540)%360)-180) : 0;
}
function parseReply(body, fix) {
    const row = body && Array.isArray(body.addresses) && body.addresses[0];
    const a = row && row.address;
    if (!a || typeof a.speedLimit !== 'string') return null;
    const m = /^(\d+(?:\.\d+)?)KPH$/.exec(a.speedLimit);
    const limit = m && Number(m[1]);
    if (!Number.isInteger(limit) || limit < 5 || limit > 160) return null;
    const coords = typeof row.position === 'string' ? row.position.split(',').map(Number) : [];
    if (coords.length !== 2 || !coords.every(Number.isFinite) || Math.abs(coords[0])>90 || Math.abs(coords[1])>180 ||
        distance(fix,{lat:coords[0],lon:coords[1]})>50) return null;
    return {limit, road:String(a.streetName || (Array.isArray(a.routeNumbers) && a.routeNumbers.join('/')) || '').slice(0,80)};
}
function reusable(result, fix, speed, way, now) {
    if (!result || !fix || !Number.isFinite(speed) || now < result.at) return false;
    const stopped = speed < 2;
    if (now-result.at > (stopped?120000:12000)) return false;
    if (distance(result.fix,fix) > (stopped?15:180)) return false;
    if (!stopped && headingDelta(result.fix.heading,fix.heading)>35) return false;
    if (result.way && way && result.way !== way) return false;
    return true;
}
function readUsbKey(mountsFile, root) {
    const dir = root || '/media';
    const mounts = fs.readFileSync(mountsFile || '/proc/mounts', 'utf8');
    const candidates = [];
    for (const line of mounts.split('\n')) {
        const field = line.split(' ')[1];
        if (!field) continue;
        const mount = field.replace(/\\([0-7]{3})/g, (m, o) => String.fromCharCode(parseInt(o, 8)));
        if (path.dirname(mount) !== dir) continue;
        const file = path.join(mount, 'tomtom-key.txt');
        let stat;
        try { stat = fs.lstatSync(file); } catch (e) { if (e.code === 'ENOENT') continue; throw Error('USB unreadable'); }
        if (!stat.isFile() || stat.size > 256) throw Error('Invalid USB key file');
        const key = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
        if (!validKey(key)) throw Error('Invalid USB key format');
        if (candidates.indexOf(key) < 0) candidates.push(key);
    }
    if (candidates.length !== 1) throw Error(candidates.length ? 'Multiple different USB keys' : 'tomtom-key.txt not found');
    return candidates[0];
}
class TomTom {
    constructor(dir) {
        this.file=path.join(dir,'tomtom_auth.json');
        this.key=null; this.result=null; this.last=null; this.pending=null;
        this.status='Not configured'; this.next=0; this.count=0; this.generation=0;
        this.httpCount=0; this.networkErrors=0; this.okCount=0;
        this.dns='-'; this.tls='-'; this.http='-';
        try { const k=JSON.parse(fs.readFileSync(this.file,'utf8')).key; if(validKey(k)) {this.key=k;this.status='Ready';} } catch(e) {}
    }
    save(key) {
        if (!validKey(key)) throw Error('Invalid key format');
        const temp=this.file+'.tmp';
        fs.writeFileSync(temp, JSON.stringify({key}), {mode:0o600});
        fs.chmodSync(temp,0o600);
        fs.renameSync(temp,this.file);
        this.stop(); this.key=key; this.status='Ready';
    }
    stop() {
        this.generation++; if(this.pending) {this.pending.abort();this.pending=null;}
        this.result=null;this.last=null;this.next=0;
        this.status=this.key?'Ready':'Not configured';
        this.dns='-'; this.tls='-'; this.http='-';
    }
    force() { if(this.pending)return; this.next=0;this.last=null;this.result=null;this.status=this.key?'Ready':'Not configured'; }
    tick(fix,speed,way,now) {
        if(!this.key || !fix || !Number.isFinite(speed) || fix.age>2500 || this.pending || now<this.next) return;
        const stopped=speed<2, last=this.last;
        if(last) {
            const changed=(way && last.way && way!==last.way) || headingDelta(last.fix.heading,fix.heading)>35;
            if(now-last.at<3000) return;
            if(stopped && distance(last.fix,fix)<15 && now-last.at<120000 && this.result) return;
            if(!changed && now-last.at<(stopped?15000:speed<65?5000:10000) && distance(last.fix,fix)<120) return;
        }
        const generation=this.generation, queryFix=Object.assign({},fix);
        this.last={at:now,fix:queryFix,way};this.count++;this.status='Requesting';
        this.dns='Pending';this.tls='-';this.http='-';
        const hd=Number.isFinite(fix.heading)&&speed>=2?'&heading='+((fix.heading%360+360)%360).toFixed(1):'';
        const query='/search/2/reverseGeocode/'+fix.lat.toFixed(6)+','+fix.lon.toFixed(6)+'.json?returnSpeedLimit=true&radius=50'+hd+'&key='+encodeURIComponent(this.key);
        let req, timeout, done=false;
        const finish=(status,result,backoff)=>{
            if(done)return;done=true;clearTimeout(timeout);
            if(generation!==this.generation)return;
            this.pending=null;this.status=status;this.result=result||null;
            if (/^(Network|Timeout)/.test(status)) this.networkErrors++;
            if (status==='OK') this.okCount++;
            this.next=Date.now()+(backoff||0);
        };
        try {
            req=https.request({hostname:'api.tomtom.com',port:443,path:query,method:'GET',agent:false,headers:{accept:'application/json'}},res=>{
                if(generation!==this.generation || done){res.resume();return;}
                this.dns='OK';this.tls='OK';this.http=String(res.statusCode);this.httpCount++;
                let body='', bytes=0;
                res.on('data',chunk=>{
                    bytes+=chunk.length;
                    if(bytes>65536){finish('Response too large',null,30000);req.abort();return;}
                    body+=chunk.toString('utf8');
                });
                res.on('error',()=>finish('Network error',null,30000));
                res.on('end',()=>{
                    if(res.statusCode!==200){finish(res.statusCode===401?'HTTP 401 - check API key':res.statusCode===403?'HTTP 403 - check API access':'HTTP '+res.statusCode,null,[401,403,429].indexOf(res.statusCode)>=0?300000:30000);return;}
                    let value;try{value=parseReply(JSON.parse(body),queryFix);}catch(e){finish('Invalid response',null,30000);return;}
                    finish(value?'OK':'No posted limit',value&&Object.assign(value,{at:now,fix:queryFix,way}),0);
                });
            });
            this.pending=req;
            const live=()=>generation===this.generation&&!done;
            req.on('socket',socket=>{
                socket.on('lookup',err=>{if(live())this.dns=err?'Failed':'OK';});
                socket.on('connect',()=>{if(live()){this.dns='OK';this.tls='Pending';}});
                socket.on('secureConnect',()=>{if(live()){this.dns='OK';this.tls='OK';}});
            });
            req.on('error',e=>{
                const code=e&&typeof e.code==='string'&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'ERROR';
                if(live()){
                    if(code==='EAI_AGAIN'||code==='ENOTFOUND')this.dns='Failed';
                    else if(this.tls==='Pending')this.tls='Failed';
                }
                finish('Network: '+code,null,30000);
            });
            timeout=setTimeout(()=>{finish('Timeout',null,30000);req.abort();},8000);
            req.end();
        }catch(e){finish('Network error',null,30000);}
    }
    current(fix,speed,way,now) {return reusable(this.result,fix,speed,way,now)?this.result:null;}
}
module.exports={TomTom,validKey,parseReply,reusable,readUsbKey};
