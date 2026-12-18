'use strict';
const { PLAN } = require('./capture_plan');
const DEFAULT_INSTANCE = '1';
const MAX_INSTANCES = 3;
const POLL_MS = 20000;
const RETRY_MS = 90000;
const GAP = 'de.bmw.dass.GapVehicleAhead';

function instancesFor(catalog, iface) {
    if (iface === GAP || !catalog || !catalog.instances) return [DEFAULT_INSTANCE];
    const ids = (catalog.instances[iface] || []).slice();
    ids.sort((a,b) => a === DEFAULT_INSTANCE ? -1 : b === DEFAULT_INSTANCE ? 1 : a.localeCompare(b));
    return ids.slice(0, MAX_INSTANCES);
}
const errorText = e => String(e && e.message || e || '').slice(0,200);
const active = s => !!s.available;

class Diagnostics {
    constructor(rec, signals, now) {
        this.rec = rec;
        this.signals = signals;
        this.now = now || Date.now;
        this.entries = [];
        this.tasks = [];
        this.running = true;
        this.busy = false;
    }
    add(iface, instance, sub) {
        if (!this.running || !this.rec.active) return;
        let config, configError = null;
        try { config = this.signals.loadConfig(iface); }
        catch(e) { configError = errorText(e); }
        const fields = {};
        Object.keys(PLAN[iface]).forEach(f => {
            const c = config && config.fields && config.fields[f];
            fields[f] = { present: !!c, getter: !!(c && c.getter), configKeys: c ? Object.keys(c).sort() : [] };
            if (PLAN[iface][f].indexOf('r') >= 0 && fields[f].getter && sub.proxy && typeof sub.proxy.getValue === 'function') {
                this.tasks.push({iface, instance, sub, field:f, due:0});
            }
        });
        this.entries.push({iface, instance, sub, available:active(sub)});
        this.rec.meta('subscription', {iface, instance, available:active(sub), error:sub.error ? errorText(sub.error) : null, configError, fields});
    }
    tick() {
        if (!this.running || !this.rec.active) return Promise.resolve();
        this.entries.forEach(e => {
            const available = active(e.sub);
            if (available !== e.available) {
                e.available = available;
                this.rec.meta('availability', {iface:e.iface, instance:e.instance, available});
            }
        });
        if (this.busy || !this.rec.active) return Promise.resolve();
        const now = this.now();
        const task = this.tasks.filter(t => t.due <= now && active(t.sub)).sort((a,b) => (a.field==='codingData'?-1:0) - (b.field==='codingData'?-1:0) || a.due-b.due)[0];
        if (!task) return Promise.resolve();
        task.due = now + POLL_MS;
        this.busy = true;
        const live = () => this.running && this.rec.active;
        return Promise.resolve().then(() => {
            if (!live() || !active(task.sub)) return;
            return Promise.resolve(task.sub.proxy.getValue(task.field, 3000)).then(value => {
                if (!live()) return;
                if (value === undefined || value === null) {
                    task.due = this.now() + RETRY_MS;
                    this.rec.meta('get_result', {iface:task.iface, instance:task.instance, field:task.field, ok:false, error:'Empty value'});
                    return;
                }
                this.rec.meta('get_result', {iface:task.iface, instance:task.instance, field:task.field, ok:true});
                this.rec.event(task.iface, task.field, value, true, task.instance, 'get');
            });
        }).catch(e => {
            task.due = this.now() + RETRY_MS;
            if (live()) this.rec.meta('get_result', {iface:task.iface, instance:task.instance, field:task.field, ok:false, error:errorText(e)});
        }).then(() => { this.busy = false; });
    }
    stop() {
        this.running = false;
        this.entries = [];
        this.tasks = [];
    }
}

module.exports = { Diagnostics, instancesFor, POLL_MS, RETRY_MS };
