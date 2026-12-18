'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_MS = 30 * 60 * 1000;
const MAX_ROW = 65536;
const END_RESERVE = 16384;
const HEARTBEAT = 10000;
const FAST_PERIOD = 1000;
const TRANSPORT = /^(crc|alive(?:counter)?|counter|dataid|length)/i;
function semantic(value) {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(semantic);
    const out = {};
    Object.keys(value).sort().forEach(k => { if (!TRANSPORT.test(k)) out[k] = semantic(value[k]); });
    return out;
}
function signature(iface, field, value) {
    if (field === 'functionalLibraryData' && value && typeof value === 'object') {
        return JSON.stringify(semantic({xSpeedLimitAssist:value.xSpeedLimitAssist,npiData:value.npiData,vnpiDistance:value.vnpiDistance,trafficJamAssist:value.trafficJamAssist,warnBrakeCoordinator:value.warnBrakeCoordinator,pia:value.pia,pia2:value.pia2,assistData:value.assistData,assistModeDisplay:value.assistModeDisplay}));
    }
    return JSON.stringify(semantic(value));
}
function fast(field) { return field === 'statusCarSpeed2' || field === 'DataFrontVehicle' || field === 'GapVehicleDrivingAhead' || field === 'DataFrontVehicleExtended'; }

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
        this.stats = Object.create(null);
        this.started = 0;
        this.fd = null;
    }
    start(catalog, requested, captureMode) {
        if (this.active) return false;
        const head = { type: 'session', format: 'kafas-jsonl-1', appVersion: '0.1.10', session: crypto.randomBytes(8).toString('hex'), utc: new Date(this.now()).toISOString(), requested, catalog, captureMode: captureMode || 'change-or-heartbeat', fastPeriodMs: FAST_PERIOD, heartbeatMs: HEARTBEAT, durationLimitMs: MAX_MS };
        const line = JSON.stringify(head) + '\n';
        if (Buffer.byteLength(line) > this.cap - Math.min(END_RESERVE, Math.floor(this.cap / 4))) throw Error('Catalog too large for export');
        if (fs.existsSync(this.file)) fs.renameSync(this.file, this.previous);
        this.fd = fs.openSync(this.file, 'w', 0o600);
        this.active = true; this.started = this.now(); this.bytes = 0; this.count = 0; this.skipped = 0; this.last = Object.create(null); this.stats = Object.create(null);
        try { this.write(line); } catch (e) { this.stop('write error'); throw e; }
        return true;
    }
    write(line) { fs.writeSync(this.fd, line, null, 'utf8'); this.bytes += Buffer.byteLength(line); }
    event(iface, field, value, force, instance, source) {
        if (!this.active) return;
        const now = this.now(), key = iface + '.' + field + (instance && instance !== '1' ? '@' + instance : '');
        if (now - this.started >= MAX_MS) { this.stop('time limit'); return; }
        const stats = this.stats[key] || (this.stats[key] = {received:0,written:0,skipped:0});
        stats.received++;
        let sig;
        try { sig = signature(iface,field,value); } catch (e) { this.skipped++; stats.skipped++; return; }
        const last = this.last[key];
        if (!force && last && (now-last.t < HEARTBEAT && sig===last.sig || fast(field) && now-last.t<FAST_PERIOD)) { this.skipped++; stats.skipped++; return; }
        let line;
        try { line = JSON.stringify({ type: 'signal', utc: new Date(now).toISOString(), ms: now - this.started, iface, field, instance, source, value }) + '\n'; }
        catch (e) { this.skipped++; stats.skipped++; return; }
        const size = Buffer.byteLength(line);
        if (size > MAX_ROW) { this.skipped++; stats.skipped++; return; }
        if (this.bytes + size > this.cap - Math.min(END_RESERVE, Math.floor(this.cap / 4))) { this.stop('size limit'); return; }
        this.last[key] = {t:now,sig};
        try { this.write(line); this.count++; stats.written++; } catch (e) { this.stop('write error'); }
    }
    meta(kind, value) {
        if (!this.active) return;
        const line = JSON.stringify({ type: kind, utc: new Date(this.now()).toISOString(), ms: this.now() - this.started, value }) + '\n';
        if (Buffer.byteLength(line) + this.bytes > this.cap - Math.min(END_RESERVE, Math.floor(this.cap / 4))) { this.stop('size limit'); return; }
        try { this.write(line); } catch (e) { this.stop('write error'); }
    }
    tick() { if (this.active && this.now() - this.started >= MAX_MS) this.stop('time limit'); }
    stop(reason) {
        if (!this.active) return;
        this.active = false;
        try { this.write(JSON.stringify({ type: 'end', utc: new Date(this.now()).toISOString(), reason, samples: this.count, skipped: this.skipped, fields: this.stats }) + '\n'); } catch (e) {}
        try { fs.closeSync(this.fd); } catch (e) {}
        this.fd = null;
        this.reason = reason;
    }
}
module.exports = { Recorder, MAX_BYTES, MAX_MS, signature };
