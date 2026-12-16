'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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
function upload(file, transport, onRequest) {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size < 1 || st.size > MAX) return Promise.reject(Error('Invalid log size'));
    const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
    const body = seal(fs.readFileSync(file), key, iv);
    const topic = 'bmw_kfx_' + crypto.randomBytes(20).toString('hex');
    return new Promise((resolve, reject) => {
        let req, timer, done = false;
        const finish = (err, value) => {
            if (done) return; done = true; clearTimeout(timer);
            if (err) reject(err); else resolve(value);
        };
        try {
            req = transport.request({ hostname: 'ntfy.sh', port: 443, path: '/' + topic, method: 'PUT',
                timeout: 30000, headers: {'Content-Type':'application/octet-stream','Content-Length':body.length,'X-Filename':'recording.bin','X-Message':'Encrypted KAFAS recording'} }, res => {
                let chunks = [], size = 0;
                res.on('error', () => finish(Error('Relay response failed')));
                res.on('data', b => { size += b.length; if (size > 65536) { finish(Error('Relay response too large')); req.destroy(); } else chunks.push(b); });
                res.on('end', () => {
                    try {
                        if (res.statusCode < 200 || res.statusCode >= 300) throw Error('Relay HTTP ' + res.statusCode);
                        const response = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                        const id = attachmentId(response.attachment && response.attachment.url);
                        finish(null, PAGE + '#id=' + encodeURIComponent(id) + '&k=' + key.toString('hex'));
                    } catch (e) { finish(e); }
                });
            });
            req.on('error', () => finish(Error('Relay connection failed')));
            req.on('timeout', () => { finish(Error('Relay timeout')); req.destroy(); });
            timer = setTimeout(() => { finish(Error('Relay timeout')); req.destroy(); }, 60000);
            if (onRequest) onRequest(() => { finish(Error('Export cancelled')); req.destroy(); });
            req.end(body);
        } catch (e) { finish(e); }
    });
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
module.exports = { seal, attachmentId, upload, copyUsb };
