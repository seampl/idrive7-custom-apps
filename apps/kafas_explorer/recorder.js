'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_MS = 30 * 60 * 1000;
const MAX_ROW = 65536;
const PERIOD = 200;

class Recorder {
    constructor(dir, opts) {
        this.dir = dir;
        this.file = path.join(dir, 'kafas-latest.jsonl');
        this.previous = path.join(dir, 'kafas-previous.jsonl');
        this.now = opts && opts.now || Date.now;
        this.cap = opts && opts.cap || MAX_BYTES;
        this.active = false;
        this.count = 0;
        this.bytes = 0;
        this.skipped = 0;
        this.last = Object.create(null);
        this.started = 0;
        this.fd = null;
    }
    start(catalog, requested) {
        if (this.active) return false;
        const head = { type: 'session', format: 'kafas-jsonl-1', appVersion: '0.1.2', session: crypto.randomBytes(8).toString('hex'), utc: new Date(this.now()).toISOString(), requested, catalog, rateLimitMs: PERIOD, durationLimitMs: MAX_MS };
        const line = JSON.stringify(head) + '\n';
        if (Buffer.byteLength(line) > this.cap - 4096) throw Error('Catalog too large for export');
        if (fs.existsSync(this.file)) fs.renameSync(this.file, this.previous);
        this.fd = fs.openSync(this.file, 'w', 0o600);
        this.active = true; this.started = this.now(); this.bytes = 0; this.count = 0; this.skipped = 0; this.last = Object.create(null);
        try { this.write(line); } catch (e) { this.stop('write error'); throw e; }
        return true;
    }
    write(line) { fs.writeSync(this.fd, line, null, 'utf8'); this.bytes += Buffer.byteLength(line); }
    event(iface, field, value, force) {
        if (!this.active) return;
        const now = this.now(), key = iface + '.' + field;
        if (now - this.started >= MAX_MS) { this.stop('time limit'); return; }
        if (!force && this.last[key] !== undefined && now - this.last[key] < PERIOD) { this.skipped++; return; }
        let line;
        try { line = JSON.stringify({ type: 'signal', utc: new Date(now).toISOString(), ms: now - this.started, iface, field, value }) + '\n'; }
        catch (e) { this.skipped++; return; }
        const size = Buffer.byteLength(line);
        if (size > MAX_ROW) { this.skipped++; return; }
        if (this.bytes + size > this.cap - 4096) { this.stop('size limit'); return; }
        this.last[key] = now;
        try { this.write(line); this.count++; } catch (e) { this.stop('write error'); }
    }
    meta(kind, value) {
        if (!this.active) return;
        const line = JSON.stringify({ type: kind, utc: new Date(this.now()).toISOString(), ms: this.now() - this.started, value }) + '\n';
        if (Buffer.byteLength(line) + this.bytes > this.cap - 4096) { this.stop('size limit'); return; }
        try { this.write(line); } catch (e) { this.stop('write error'); }
    }
    tick() { if (this.active && this.now() - this.started >= MAX_MS) this.stop('time limit'); }
    stop(reason) {
        if (!this.active) return;
        this.active = false;
        try { this.write(JSON.stringify({ type: 'end', utc: new Date(this.now()).toISOString(), reason, samples: this.count, skipped: this.skipped }) + '\n'); } catch (e) {}
        try { fs.closeSync(this.fd); } catch (e) {}
        this.fd = null;
        this.reason = reason;
    }
}
module.exports = { Recorder, MAX_BYTES, MAX_MS };
