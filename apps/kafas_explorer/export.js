'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const PART_LIMIT = 1800000;
const MAX = 4 * 1024 * 1024;
const PAGE = 'https://seampl.github.io/idrive7-custom-apps/kafas.html';
function seal(data, key, iv) {
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
    return Buffer.concat([Buffer.from('KFX1'), iv, cipher.getAuthTag(), encrypted]);
}
function attachmentId(url) {
    const m = /^https:\/\/ntfy\.sh\/file\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?)$/.exec(url || '');
    if (!m) throw Error('Invalid attachment URL');
    return m[1];
}
function sendPart(body, topic, name, transport, onRequest) {
    return new Promise((resolve, reject) => {
        let req, timer, done = false;
        const finish = (err, value) => {
            if (done) return; done = true; clearTimeout(timer);
            if (err) reject(err); else resolve(value);
        };
        try {
            req = transport.request({ hostname: 'ntfy.sh', port: 443, path: '/' + topic, method: 'PUT',
                timeout: 30000, headers: {'Content-Type':'application/octet-stream','Content-Length':body.length,'X-Filename':name,'X-Message':'Encrypted KAFAS recording'} }, res => {
                let chunks = [], size = 0;
                res.on('error', () => finish(Error('Relay response failed')));
                res.on('data', b => { size += b.length; if (size > 65536) { finish(Error('Relay response too large')); req.destroy(); } else chunks.push(b); });
                res.on('end', () => {
                    try {
                        if (res.statusCode < 200 || res.statusCode >= 300) throw Error('Relay HTTP ' + res.statusCode);
                        const response = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                        finish(null, attachmentId(response.attachment && response.attachment.url));
                    } catch (e) { finish(e); }
                });
            });
            req.on('error', e => finish(Error('Relay connection: ' + (e && /^[A-Z0-9_]+$/.test(e.code || '') ? e.code : 'failed'))));
            req.on('timeout', () => { finish(Error('Relay timeout')); req.destroy(); });
            timer = setTimeout(() => { finish(Error('Relay timeout')); req.destroy(); }, 60000);
            if (onRequest) onRequest(() => { finish(Error('Export cancelled')); req.destroy(); });
            req.end(body);
        } catch (e) { finish(e); }
    });
}
function recordingInfo(file) {
    try {
        const st=fs.statSync(file);
        if(!st.isFile()||st.size<1||st.size>MAX)return null;
        const raw=fs.readFileSync(file), end=raw.indexOf(10);
        if(end<0)return null;
        const h=JSON.parse(raw.slice(0,end).toString('utf8'));
        if(h.type!=='session'||h.format!=='kafas-jsonl-1'||typeof h.session!=='string'||!/^([a-f0-9]{16})$/.test(h.session))return null;
        return {size:st.size,mode:h.captureMode==='uds-probe'?'ECU':'Sensors',session:h.session,utc:h.utc};
    }catch(e){return null;}
}
function readPayload(file) {
    const files=Array.isArray(file)?file:[file];
    if(files.length<1||files.length>2||new Set(files).size!==files.length)throw Error('Invalid log selection');
    const parts=[];
    let size=0;
    for(const f of files){
        const st=fs.statSync(f);
        if(!st.isFile()||st.size<1||st.size>MAX)throw Error('Invalid log size: '+st.size);
        if(size+st.size>MAX)throw Error('Combined logs exceed 4 MiB; export separately');
        const b=fs.readFileSync(f);
        if(size+b.length>MAX)throw Error('Combined logs exceed 4 MiB; export separately');
        parts.push(b);size+=b.length;
        if(files.length>1&&b[b.length-1]!==10){parts.push(Buffer.from('\n'));size++;}
    }
    if(size>MAX)throw Error('Combined logs exceed 4 MiB; export separately');
    return Buffer.concat(parts,size);
}
async function upload(file, transport, onRequest, onProgress) {
    const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
    const raw = readPayload(file);
    const zipped = zlib.gzipSync(raw, {level:6});
    const body = seal(zipped.length < raw.length ? zipped : raw, key, iv);
    const topic = 'bmw_kfx_' + crypto.randomBytes(20).toString('hex');
    const ids = [], total = Math.ceil(body.length/PART_LIMIT);
    for (let i=0; i<total; i++) {
        if (onProgress) onProgress({part:i+1,total,bytes:body.length,original:raw.length});
        const part = body.slice(i*PART_LIMIT,(i+1)*PART_LIMIT);
        const id = await sendPart(part,topic,'recording-'+(i+1)+'.bin',transport,onRequest);
        if (ids.indexOf(id)>=0) throw Error('Duplicate attachment ID');
        ids.push(id);
    }
    return PAGE + '?request=' + crypto.randomBytes(8).toString('hex') + '#id=' + encodeURIComponent(ids.join(',')) + '&k=' + key.toString('hex');
}
function copyUsb(file) {
    if (!fs.statSync(file).isFile()) throw Error('No log');
    const dirs = [];
    for (const root of ['/media', '/run/media']) {
        let names;
        try { names = fs.readdirSync(root); } catch (e) { continue; }
        for (const n of names) {
            const p = path.join(root,n);
            if (root === '/media') dirs.push(p);
            else { try { fs.readdirSync(p).forEach(x => dirs.push(path.join(p,x))); } catch (e) {} }
        }
    }
    const mounted = fs.readFileSync('/proc/mounts','utf8').split('\n').map(l => l.split(' ')[1]).filter(Boolean).map(s => s.replace(/\\040/g,' '));
    for (const dir of dirs) {
        if (mounted.indexOf(dir) < 0) continue;
        try {
            const dest = path.join(dir,'kafas-' + crypto.randomBytes(5).toString('hex') + '.jsonl');
            fs.writeFileSync(dest, fs.readFileSync(file), {flag:'wx',mode:0o600});
            return true;
        } catch (e) {}
    }
    return false;
}
module.exports = { seal, attachmentId, upload, copyUsb, recordingInfo, readPayload, PART_LIMIT, MAX };
