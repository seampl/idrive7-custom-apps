'use strict';
/**
 * Speed Limit - the speed limit of the road the car is on, on the cluster's map and the head-up display, from an
 * offline OpenStreetMap pack (georgia.pack, kit/tools/pack_sli.py). Read only: it subscribes to the car's position,
 * speed and power state and writes nothing to any unit.
 *
 * Starts with the car (app.json "autostart": background() runs without screens). It works only while it is shown
 * somewhere (setting "Show on": Cluster, HUD, or both) and the car is on (power state 7 ignition, 8 starting,
 * 10 drive-ready, 12 ending): then it matches the position to a road twice a second (every 2 s, without matching
 * again, while standing still) and
 * shows the limit. Otherwise it idles: the position and speed subscriptions are dropped, the map file is closed,
 * the cluster-render connection goes (the HUD and the cluster are given back) and no timer runs; only the power
 * state stays subscribed, so it wakes with the car.
 *
 * The app's page is the HMI's own list (no GPU renderer), laid out as Maps on cluster's (below). Its settings are
 * app.json "hidden" ones: the page itself shows and changes them.
 *
 * In the car: the driver corrects the limit of the road the car is on (fixes.js, data/corrections.json, kept by app
 * updates and new maps), and the drive log (setting "driveLog") writes a line to the app's log each time the road or
 * the limit changes; the page's "Show the log as QR codes" puts the log on screen for a phone photo (qrlog.js).
 */
const path = require('path');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const { LimitPack } = require('./limitpack');
const { Matcher } = require('./matcher');
const { Position, DemoDrive } = require('./position');
const { Cameras, camText, CAMERA_RANGES, cameraRange } = require('./cameras');
const { CameraSound } = require('./camera_sound');
const { MODES, VOLUMES, mode: soundMode, volume: soundVolume } = require('./camera_voice');
const { CameraHeading, chooseCamera, loadCameraPack, importUsb } = require('./lufop_pack');
const { Blitzer, mergeCamera } = require('./blitzer_live');
const { Outputs, TARGETS } = require('./outputs');
const { Fixes } = require('./fixes');
const { unmerc } = require('./limitpack');

const APP_ID = 'speed_limit';
const { RegionalPack } = require('./regional_pack');
function openRegionalPack() { return new RegionalPack(__dirname); }
const TICK_MS = 500;            // driving: twice a second
const STILL_MS = 2000;          // standing still (a light, a jam): every 2 s
const BOOT_WAIT_MS = 5000;      // at start-up, the time the power state has to arrive before the app runs without it
const { canHold } = require('./stationary_hold');
const { TomTom, validKey, readUsbKey } = require('./tomtom');
const KEY_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const { PhonePair, pairingLinkRows } = require('./phone_pair');
const ACTIVE = { 7: true, 8: true, 10: true, 12: true };
const DRIVE_LOG_PER_MIN = 40;   // the drive log's most lines a minute (a road that flips back and forth)

/* ---------- the engine: runs with or without the app's screens ---------- */
class Engine {
    constructor(bg) {
        this.log = bg.log;
        this.settings = bg.settings;
        this.signals = bg.signals;
        this.pack = null;               // open only while active
        this.matcher = null;
        this.meta = null;               // the map's META (its date, for the page), read once
        this.packError = '';
        this.region = null;
        this.mapState = 'Idle'; this.coverage = [];
        try { const p = openRegionalPack(); this.meta = p.meta; this.log.info('map: ' + p.describe()); p.close(); } catch (e) { this.packError = String(e.message || e); this.log.error('map: ' + this.packError); }
        this.fixes = new Fixes(path.join(bg.dataDir || '.', 'corrections.json'), this.log);
        if (this.fixes.count) this.log.info('corrections: ' + this.fixes.count + (this.fixes.count === 1 ? ' road' : ' roads'));
        this.drive = { key: '', minute: 0, n: 0 };   // the drive log's last line and its lines this minute
        this.position = new Position(this.signals, this.log);
        this.tomtom = new TomTom(bg.dataDir || '.');
        this.blitzer = new Blitzer(this.log);
        this.pair = new PhonePair(key => { this.tomtom.save(key); this.settings.set('dataSource','hybrid'); }, () => this._changed(), () => this.active && this.position.speedKmh(Date.now()) !== null && this.position.speedKmh(Date.now()) < 2, this.log);
        this.outputs = new Outputs(APP_ID, this.log, this.settings);
        this.demoOn = false;   // the PC's emulator and preview; never set in a car
        this.demo = null;
        this.condition = undefined;
        this.carOn = undefined;         // from the power state; undefined: not known (then it runs)
        this.active = false;
        this.timer = null;
        this.bootTimer = null;
        this.res = null;
        this.view = null;
        this.stationaryLimit = null;
        this.preview = null;
        this.speed = null;
        this.fix = null;
        this.cams = null;
        this.cameraRegion = null;
        this.camera = null;             // { dist, ms } of the one ahead
        this.cameraDir = bg.dataDir || '.';
        this.lufop = null; this.lufopInfo = 'Not loaded'; this.lufopImport = '';
        this.cameraHeading = new CameraHeading();
        this.listeners = [];
        this.cameraSound = new CameraSound(this.signals,()=>this.active&&!this.demoOn&&this.settings.get('cameraSound')===true&&this.settings.get('cameras')==='warn',this.log,null,()=>({mode:soundMode(this.settings),volume:soundVolume(this.settings.get('cameraVolume'))}));
        if(bg.app&&bg.app.on)bg.app.on('shutdown',()=>{this.cameraSound.shutdown();this.blitzer.stop();});
        this.settings.onChange((k) => {
            if (k === 'show') this._evaluate();
            if ((k === 'cameraSound' && this.settings.get('cameraSound')!==true)||(k === 'cameras' && this.settings.get('cameras')!=='warn')) this.cameraSound.cancel();
            if (k === 'blitzerLive' && this.settings.get('blitzerLive')!==true) { this.blitzer.stop(); if(this.camera&&this.camera.source==='Blitzer'){this.camera=null;this._decide(Date.now());} }
            if (k === 'dataSource') { this.tomtom.stop(); this._decide(Date.now()); }
            if (k === 'cameras' && this.settings.get('cameras') !== 'warn') {
                this.blitzer.stop();
                this.camera = null; this.cams = null; this.cameraRegion = null; this.cameraHeading.reset();
                this._decide(Date.now());
            }
            if (k === 'cameraPotential') { this.camera = null; this._decide(Date.now()); }
            if (/^def/.test(k) && this.matcher) this.matcher.setDefaults(this.defaults());
            if (this.active) this.outputs.update(this.outputView(Date.now()), Date.now());
            this._changed();
        });
    }

    defaults() {
        return { explicitOnly: true };
    }

    async start() {
        // the power state: the one subscription kept while idle
        const sub = await Promise.resolve(this.signals.watch('de.bmw.infrastructure.VehicleCondition', '1', {
            VehicleCondition: (v) => this._condition(Car.conditionOf(v && v.statusConditionVehicle)),
        }, this.log)).catch((e) => ({ error: String(e) }));
        if (this.demoOn) { this.log.info('demo drive (no car)'); this.carOn = true; } else if (sub && sub.error) this.log.warn('power state not available (' + sub.error + '): running while the app runs');
        else if (this.condition === undefined) {
            // the head unit starting up: wait for the power state before running (a parked car's start-up then never
            // opens the map or subscribes to anything); without one after BOOT_WAIT_MS, run while the app runs
            this.bootTimer = setTimeout(() => { this.bootTimer = null; this._evaluate(); }, BOOT_WAIT_MS);
            return;
        }
        this._evaluate();
    }

    enabled() { return this.settings.get('show') !== 'off'; }

    /** Run while shown somewhere and the car is on (or its state is not known). */
    _evaluate() { if (!this.bootTimer) this._setActive(this.enabled() && this.carOn === true && !this.packError); }

    _condition(c) {
        if (c === undefined || c === this.condition) return;
        this.condition = c;
        if (this.bootTimer) { clearTimeout(this.bootTimer); this.bootTimer = null; }
        if (!this.demoOn) this.carOn = !!ACTIVE[c];
        this._evaluate();
    }

    _setActive(on) {
        if (on === this.active) return;
        this.active = on;
        if (on) {
            this.log.info('on: matching');
            try {
                this.pack = openRegionalPack();
                this.matcher = new Matcher(this.pack, { defaults: this.defaults() });
                this.cams = null; this.cameraRegion = null;
                if (this.demoOn) this.demo = new DemoDrive(this.pack, { way: this.settings.get('demoWay'), speed: this.settings.get('demoSpeed') });
            } catch (e) { this.packError = String(e.message || e); this.log.error('map: ' + this.packError); this.active = false; return; }
            this.loadLufop();
            if (!this.demoOn) this.position.start().catch((e) => this.log.warn('position: ' + e));
            this.outputs.start();
            this._schedule(0);
        } else {
            this.log.info((this.enabled() ? 'car off' : 'switched off') + ': idle (subscriptions dropped, map closed, HUD and cluster given back)');
            clearTimeout(this.timer); this.timer = null;
            this.cameraSound.cancel();
            this.position.stop().catch(() => {});
            this.tomtom.stop();this.blitzer.stop();
            if (this.pair.active) this.pair.close();
            this.outputs.stop();
            if (this.pack) this.pack.close();
            this.pack = null; this.matcher = null; this.demo = null; this.cams = null; this.camera = null; this.cameraRegion = null;
            this.view = null; this.res = null; this.fix = null; this.speed = null; this.region = null;
            this.lufop = null; this.cameraHeading.reset();
            this.stationaryLimit = null;
            this.preview = null;
            this.mapState = 'Idle'; this.coverage = [];
        }
        this._changed();
    }

    loadLufop() {
        const loaded=loadCameraPack(this.cameraDir,__dirname);
        this.lufop=loaded.pack;
        this.lufopInfo=loaded.pack ? loaded.pack.count+' records / '+loaded.pack.meta.fileDates.join(', ')+' / '+loaded.location : 'Not installed';
        if(loaded.errors.length){this.lufopInfo+=' / read error';this.log.warn('Lufop: '+loaded.errors.join('; '));}
        this.log.info('Lufop: '+this.lufopInfo);
    }

    importLufop() {
        if(!this.pair.parked())return;
        try{importUsb(this.cameraDir);this.loadLufop();this.lufopImport='Imported';}
        catch(e){this.lufopImport=String(e.message||e).slice(0,100);}
        this._changed();
    }

    /** The next tick: twice a second while driving, every 2 s while standing still; none while idle. */
    _schedule(ms) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { this.timer = null; if (this.active) { this._tick(); if (this.active) this._schedule(this._still() ? STILL_MS : TICK_MS); } }, ms);
    }

    /** Standing still on a matched road: nothing to match again (the position only wanders). */
    _still() { return this.speed !== null && this.speed < 2 && !!this.fix && !!this.res && this.res.state === 'match'; }

    _tick() {
        const now = Date.now();
        if (!this.demo) { this.position.poll(now); this.outputs.tick(now); } else this.outputs.tick(now);
        this.fix = this.demo ? this.demo.fix(now) : this.position.fix(now);
        this.speed = this.demo ? this.demo.speedKmh(now) : this.position.speedKmh(now);
        try {
            this.coverage = this.fix ? this.pack.regionsAt(this.fix.x, this.fix.y) : [];
            if (!this.fix || !this.coverage.length) {
                this.pack.close();
                this.matcher.reset();
                this.res = null;
            } else this.res = this.matcher.update(this.fix, now);
            const scan = this.matcher.scan;
            if (!this.fix) this.mapState = 'No GPS fix';
            else if (!this.coverage.length) this.mapState = 'Outside installed maps';
            else if (this.res && this.res.state === 'match') this.mapState = this.res.limit || this.res.unlimited || this.res.conditional ? 'Matched' : 'Matched / no explicit limit';
            else if (this.res && this.res.state === 'hold') this.mapState = 'Holding previous road';
            else if (scan && scan.nearby && !scan.accepted) this.mapState = 'Heading rejected';
            else this.mapState = 'No mapped segment nearby';
            const region = this.res && this.res.state === 'match' ? this.pack.regionOf(this.res.piece) : null;
            if (region !== this.region) {
                this.region = region;
                this.log.info('map region: ' + (region || 'no match'));
            }
        } catch (e) {
            this.res = null; this.region = null;
            this.mapState = 'Map read error'; this.coverage = [];
            this.matcher.reset();
            this.pack.close();
            this.log.warn('regional map: ' + String(e.message || e));
        }
        if (this.pair.active && !this.pair.parked()) this.pair.close('Car moving or speed unknown');
        if (!this.demo && this.settings.get('dataSource') !== 'osm') this.tomtom.tick(this.fix,this.speed,this.res && this.res.state === 'match' ? this.res.way : 0,now);
        this.camera = null;
        const warningDistance=cameraRange(this.settings.get('cameraDistance'));
        if (this.settings.get('cameras') === 'warn' && this.fix && this.region && this.res && this.res.state === 'match' && this.matcher.heading != null) {
            try {
                if (this.cameraRegion !== this.region || !this.cams) {
                    this.cams = new Cameras(this.pack.camerasFor(this.res.piece));
                    this.cameraRegion = this.region;
                }
                this.camera = this.cams.update(this.fix, this.matcher.heading, now, warningDistance);
            } catch (e) {
                this.cams = null; this.cameraRegion = null;
                this.log.warn('camera data: ' + String(e.message || e));
            }
        } else {
            this.cams = null; this.cameraRegion = null;
        }
        if (this.settings.get('cameras') === 'warn' && !this.demo) {
            const heading=this.cameraHeading.update(this.fix,this.speed,now);
            const extra=this.lufop&&this.lufop.ahead(this.fix,heading,this.settings.get('cameraPotential')===true,warningDistance);
            this.camera=chooseCamera(this.camera,extra);
            if(this.settings.get('blitzerLive')===true){
                this.blitzer.enable();this.blitzer.tick(this.fix,this.speed,now);
                this.camera=mergeCamera(this.camera,this.blitzer.ahead(this.fix,heading,warningDistance,now));
            }else if(this.blitzer.enabled)this.blitzer.stop();
        } else {this.cameraHeading.reset();if(this.blitzer.enabled)this.blitzer.stop();}
        this._decide(now);
        this.outputs.update(this.outputView(now), now);
        try {
            this.cameraSound.update(this.fix&&Number.isFinite(this.speed)&&this.speed>=2&&!this.preview?this.camera:null,now);
        } catch(e) { this.log.warn('camera sound: '+String(e.message||e)); }
        if (this.settings.get('driveLog') !== false) this._driveLog(now);
        this._changed();
    }

    /** The drive log: a line when the road, its limit or what is shown changes (a few a minute), for a report. */
    _driveLog(now) {
        const r = this.res, v = this.view, f = this.fix;
        const lim = o => !o ? '-' : (o.unlimited ? 'none' : o.limit || '-') + (o.conditional ? ' / ' + (o.conditional.unlimited ? 'none' : o.conditional.limit) + ' @ ' + o.conditional.plate : '') + (o.corrected ? 'c' : o.inferred ? 'd' : '');
        const mode = this.settings.get('dataSource') || 'osm';
        const network = mode === 'osm' ? 'offline' : this.tomtom.status;
        const key = this.mapState + ' [' + this.coverage.join(', ') + '] ' + mode + ' ' + network + ' / ' + (r ? r.state + ' way ' + (r.way || '-') + ' ' + lim(r) : 'none') + ' shown ' + lim(v) + (v && v.camera ? ' cam '+(this.camera&&this.camera.source||'OSM')+' '+(this.camera&&this.camera.kind||'') : '');
        if (this.tomtom.status === 'Requesting' && mode !== 'osm') return;
        if (key === this.drive.key) return;
        const minute = Math.floor(now / 60000);
        if (minute !== this.drive.minute) { this.drive.minute = minute; this.drive.n = 0; }
        if (++this.drive.n > DRIVE_LOG_PER_MIN) return;
        this.drive.key = key;
        let at = '';
        if (f) {
            const ll = f.lat != null ? [f.lat, f.lon] : unmerc(f.x, f.y);
            at = ' at ' + ll[0].toFixed(5) + ',' + ll[1].toFixed(5) + (this.matcher && this.matcher.heading != null ? ' h' + Math.round(this.matcher.heading) : '') +
                (this.speed != null ? ' ' + Math.round(this.speed) + 'km/h' : '') + (f.source ? ' ' + f.source : '') + (r && r.dist != null ? ' ' + Math.round(r.dist) + 'm off' : '');
        }
        this.log.info('drive: ' + key + (r && r.corrected ? ' (map ' + (r.mapLimit || '-') + (r.mapInferred ? 'd' : '') + ')' : '') + at);
    }

    /** The road the car is on now, for a correction: { way, dir, P } or null. */
    road() {
        const r = this.res;
        if (!this.active || !this.pack || !r || !r.way || r.piece < 0 || (r.state !== 'match' && r.state !== 'hold')) return null;
        return { way: r.way, dir: r.dir, P: this.pack.piece(r.piece) };
    }

    /** Correct the limit of the road the car is on (0: back to the map's). Both directions unless the map gives the
     * two directions different limits (then the one driven). -> true when done. */
    correct(kmh) {
        const rd = this.road();
        if (!rd) return false;
        if (kmh) return false;
        if (!kmh) { this.fixes.remove(rd.way, 'back to the map on the page'); this._refresh(); return true; }
        const { limitOf } = require('./matcher');
        const d = this.defaults(), same = (rd.P.flags & 1) || rd.dir === 0 || limitOf(rd.P, 1, d).limit === limitOf(rd.P, -1, d).limit;
        const old = this.fixes.get(rd.way) || { f: 0, b: 0 };
        const f = same || rd.dir > 0 ? kmh : old.f, b = same || rd.dir < 0 ? kmh : old.b;
        const ll = this.fix ? (this.fix.lat != null ? [this.fix.lat, this.fix.lon] : unmerc(this.fix.x, this.fix.y)) : null;
        this.fixes.set(rd.way, f, b, ll ? { lat: ll[0], lon: ll[1] } : null);
        this._refresh();
        return true;
    }
    /**
     * Every correction into the log, with what the map says of that road, for the QR log (kit/tools/qrlog_decode.py
     * --osm makes them a list of roads to fix in OpenStreetMap):
     *   correction: way=59594305 set=50/50 map=60d/60d oneway=1 at=41.58993,44.94827 on=2026-11-22T14:23
     * set / map: km/h along / against the way (0 none; d: the default, none tagged). The map is opened for it when the
     * app is idle (closed again right after).
     */
    logFixes() {
        const list = this.fixes.list;
        if (!list.length) return;
        const { limitOf } = require('./matcher'), { merc, groundScale } = require('./limitpack');
        let pack = this.pack, opened = false;
        try { if (!pack) { pack = openRegionalPack(); opened = true; } } catch (e) { pack = null; }
        const d = this.defaults(), lim = (L) => (L.limit || 0) + (L.inferred ? 'd' : '');
        list.forEach((r) => {
            let map = '-', ow = '-';
            if (pack && r.lat != null) {
                const xy = merc(r.lat, r.lon), ids = pack.near(xy[0], xy[1], 80 / groundScale(xy[1]));
                for (let i = 0; i < ids.length; i++) {
                    const P = pack.piece(ids[i]);
                    if (P.way !== r.way) continue;
                    map = lim(limitOf(P, 1, d)) + '/' + lim(limitOf(P, -1, d));
                    ow = P.flags & 1 ? '1' : '0';
                    break;
                }
            }
            this.log.info('correction: way=' + r.way + ' set=' + r.f + '/' + r.b + ' map=' + map + ' oneway=' + ow +
                ' at=' + (r.lat != null ? r.lat + ',' + r.lon : '-') + ' on=' + (r.at || '-'));
        });
        if (opened) pack.close();
    }

    undoFix() { if (this.fixes.undo()) this._refresh(); }
    clearFixes() { if (this.fixes.clear()) this._refresh(); }

    /** The road's limit again after a correction changed (without waiting for the next tick). */
    _refresh() {
        if (this.active && this.matcher && this.matcher.cur && this.res) this.res = this.matcher._result(this.res.state, this.matcher.cur, { candidates: this.res.candidates });
        if (this.active) { this._decide(Date.now()); this.outputs.update(this.outputView(Date.now()), Date.now()); }
        this._changed();
    }

    outputView(now) {
        if (this.preview && (now >= this.preview.until || !this.pair.parked() || this.position.speedKmh(now) > 0.5)) this.preview = null;
        return this.preview ? this.preview.view : this.view;
    }

    previewSign(view) {
        const now = Date.now();
        if (!this.pair.parked() || this.position.speedKmh(now) > 0.5) return;
        this.preview = {until: now + 8000, view: Object.assign({preview:true, over:false, inferred:false}, view)};
        this.outputs.update(this.outputView(now), now);
        this._changed();
    }

    stopPreview() {
        if (!this.preview) return;
        this.preview = null;
        this.outputs.update(this.view, Date.now());
    }

    _decide(now) {
        const r = this.res, s = this.settings;
        const thr = Number(s.get('overspeed')) || 0;
        // over from limit + threshold, back under 2 km/h below it: a speed right at it does not flip the sign (and
        // send its pixels) again and again
        const wasOver = !!(this.view && this.view.over);
        const over = (lim) => thr > 0 && this.speed !== null && lim > 0 && this.speed > lim + thr - (wasOver ? 2 : 0);
        const source = s.get('dataSource') || 'osm';
        const online = source !== 'osm' && this.tomtom.current(this.fix,this.speed,r && r.state === 'match' ? r.way : 0,now);
        const mapped = source !== 'tomtom' && r && this.fix && r.state === 'match' && !r.inferred && !r.corrected;
        if (mapped && (r.unlimited || r.conditional)) {
            this.view = {limit:r.limit, unlimited:!!r.unlimited, conditional:r.conditional || null, inferred:false,
                over:!r.conditional && !r.unlimited && over(r.limit), source:'OSM'};
            this.stationaryLimit = null;
        } else if (online && !(mapped && r.variable)) {
            this.view = {limit:online.limit, inferred:false, over:over(online.limit), source:'TomTom'};
            this.stationaryLimit = null;
        } else if (source !== 'tomtom' && r && this.fix && r.state === 'match' && r.limit && !r.inferred && !r.variable && !r.corrected) {
            this.view = { limit: r.limit, inferred: r.inferred, over: over(r.limit), corrected: !!r.corrected, source:'OSM' };
            this.stationaryLimit = this.speed !== null && this.speed >= 0 && this.speed < 2
                ? { limit: r.limit, way: r.way, x: this.fix.x, y: this.fix.y, at: now - (this.fix.age || 0) } : null;
        } else if (source !== 'tomtom' && canHold(this.stationaryLimit, this.fix, this.speed, r, now)) {
            this.view = { limit: this.stationaryLimit.limit, inferred: false, over: false, held: true, source:'OSM' };
        } else {
            this.stationaryLimit = null;
            this.view = s.get('noLimit') === 'dashes' ? { limit: null, unknown: true, inferred: false, over: false } : null;
        }
        // the camera's distance in the pill beside the sign (with "---" when no limit is known)
        if (this.camera) {
            const camera = (this.camera.potential ? '? ' : '') + camText(this.camera.dist);
            this.view = this.view ? Object.assign({}, this.view, { camera }) : { limit: null, unknown: true, inferred: false, over: false, camera };
        }
    }

    onChange(fn) { this.listeners.push(fn); }
    _changed() { for (let i = 0; i < this.listeners.length; i++) this.listeners[i](); }
}

async function background(bg) {
    const engine = new Engine(bg);
    await engine.start();
    return engine;
}

/* ---------- the page: the HMI's own list, laid out as Maps on cluster's (app.json screen "menu") ----------
 * General: Show on (Cluster, HUD, Cluster and HUD, Off), Red sign over the limit, When there's no limit (nothing, or
 * "---" as BMW's own), Speed cameras (Warn: a pill with the camera's distance joined to the sign; Off), Speed limit.
 * Cluster (on the phone map, Maps on cluster's): Cluster sign, Size (a slider), Position with Move left / right / up /
 * down and Default position.
 * HUD: HUD sign, Keep HUD sign over BMW's pop-ups, Size, Position, the moves and Default position.
 * This road: what the map says of the road the car is on, Correct its limit (Use the map, 20 ... 130 km/h), how many
 * corrections there are, Undo the last one, Clear all (pressed twice).
 * Drive log: Keep a drive log (on), Show the log as QR codes (the SL_QR screen: Previous, Next, Size).
 * A section's controls are greyed while Show on leaves its display out. Map: the data's date and licence. Info rows
 * read "Name: Value"; a row is written only when it changes, and only while the page shows. ASCII only. */
const SHOW = ['cluster', 'hud', 'both', 'off'];
const OVER = ['0', '5', '10', '15', '20'];
const NOLIMIT = ['nothing', 'dashes'];
const CAMS = ['warn', 'off'];
const SOURCES = ['osm','hybrid','tomtom'];
const FIXV = [0, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130];
// the slider's sizes (positions 0..10) and the move step on each target
const SIZES = {
    hud: [64, 72, 80, 88, 96, 104, 112, 120, 128, 136, 144],
    map: [70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180],
};
const STEP = { hud: 10, map: 20 };
/** A section's place: the HUD's, or the cluster's (the phone map). */
function placeOf(k) {
    const target = k === 'hud' ? 'hud' : 'map', T = TARGETS[target];
    return { target, show: k, size: T.size, x: T.x, y: T.y, def: T.def, sizes: SIZES[target], step: STEP[target], row: k === 'hud' ? 'SL_HUD' : 'SL_CL' };
}

function limitText(e) {
    const r = e.res, v = e.view;
    if (e.packError) return 'Speed limit: no map';
    if (!e.active) return 'Speed limit: ' + (e.enabled() ? 'car off' : 'off');
    const cam = v && v.camera ? ', speed camera in ' + v.camera : '';
    if (v && (v.unlimited || v.conditional)) return 'Speed limit: ' + (v.unlimited ? 'No numeric limit' : v.limit ? v.limit + ' km/h' : 'base unknown') + (v.conditional ? ' / ' + (v.conditional.unlimited ? 'none' : v.conditional.limit) + ' @ ' + v.conditional.plate : '') + ' / OSM' + cam;
    if (v && v.limit) return 'Speed limit: ' + v.limit + ' km/h' + (v.source ? ' / '+v.source : '') + (v.held ? ' (held at stop)' : '') + cam;
    if (cam) return 'Speed limit: not known' + cam;
    if (!e.fix) return 'Speed limit: waiting for a position';
    if (e.settings.get('dataSource') === 'tomtom') return 'Speed limit: ' + e.tomtom.status;
    return 'Speed limit: ' + e.mapState;
}

function signState(e, t) {
    const show = e.settings.get('show'), o = e.outputs.diag();
    if (show !== t && show !== 'both') return 'Off';
    if (!e.active) return e.enabled() ? 'Car off' : 'Off';
    if (!o.connected) return 'Unavailable (no cluster-render)';
    if (t === 'cluster' && !o.mapBusy) return 'Waiting for the phone map';
    if (!e.view) return 'No limit to show';
    const st = o[t === 'cluster' ? 'cluster' : 'hud'];
    return /^shown/.test(st) ? 'Shown' : /^waiting|^parked/.test(st) ? 'Waiting (' + st + ')' : 'Waiting';
}

/** How far a sign may move from its default place and stay on its display (outputs.js TARGETS). */
function room(P, s) {
    const T = TARGETS[P.target], z = Number(s.get(P.size)) || P.def;
    return { x0: z / 2 - T.cx, x1: T.w - T.cx - z / 2, y0: z / 2 - T.cy, y1: T.h - T.cy - z / 2 };
}

function posText(x, y) {
    if (!x && !y) return 'Position: Default';
    const h = x > 0 ? x + ' px right' : x < 0 ? -x + ' px left' : '', v = y > 0 ? y + ' px down' : y < 0 ? -y + ' px up' : '';
    return 'Position: ' + (h && v ? h + ', ' + v : h || v);
}

function roadText(e) {
    const rd = e.road(), r = e.res;
    if (!rd) return 'This road: ' + (e.active ? e.mapState : '-');
    const lim = (l, inf) => (l ? l + ' km/h' + (inf ? ' (default, none on the map)' : '') : 'none');
    const id = ', OSM way ' + rd.way;
    if (r.corrected) return 'This road: your ' + r.limit + ' km/h (map: ' + lim(r.mapLimit, r.mapInferred) + ')' + id;
    return 'This road: map ' + (r.unlimited ? 'no numeric limit' : lim(r.limit, r.inferred)) + (r.conditional ? ' / ' + (r.conditional.unlimited ? 'none' : r.conditional.limit) + ' @ ' + r.conditional.plate : '') + id;
}

function fixesText(e) {
    const n = e.fixes.count;
    return 'Corrections: ' + (n ? n + (n === 1 ? ' road' : ' roads') + ' (kept by updates)' : 'none');
}

function cameraDataText(e) {
    const counts = e.meta && e.meta.cameraCounts;
    if (!counts) return 'OSM cameras: no map data';
    const total = Object.keys(counts).reduce((n,k) => n + counts[k], 0);
    return 'OSM cameras: ' + (e.region && Object.prototype.hasOwnProperty.call(counts,e.region) ? counts[e.region] + ' in ' + e.region : total + ' across installed regions');
}

function mapText(e) {
    return e.meta ? 'Map: ' + e.mapState + ' / OpenStreetMap, ODbL' : 'Map: ' + (e.packError ? 'Load failed' : '-');
}

mgu.run({
    background,
    async start(ctx) {
        const { ui, settings: s } = ctx;
        const engine = ctx.background || await background(ctx);
        const done = {};
        let enteredKey = '', selectedChar = KEY_CHARS[0], manualStatus = '';
        const resetEntry = () => { enteredKey = ''; manualStatus = ''; selectedChar = KEY_CHARS[0]; };
        const once = (key, value, fn) => { if (done[key] === value) return; done[key] = value; Promise.resolve().then(fn).catch(() => {}); };
        const on = (P) => s.get('show') === P.show || s.get('show') === 'both';
        const sliders = { hud: ui.comp('SL_HUD_SIZE'), cluster: ui.comp('SL_CL_SIZE') };


        /** A display's section: its status row, size slider, position row and buttons (greyed while it is not chosen). */
        function renderPlace(k) {
            const P = placeOf(k), R = P.row, slider = sliders[k], live = on(P);
            const x = Number(s.get(P.x)) || 0, y = Number(s.get(P.y)) || 0;
            // the slider at the size nearest the setting; its text says the size itself (keyed by the place too: two
            // places can share a slider position with different sizes)
            const size = Number(s.get(P.size)) || P.def;
            let step = 0;
            P.sizes.forEach((v, i) => { if (Math.abs(v - size) < Math.abs(P.sizes[step] - size)) step = i; });
            const st = (k === 'hud' ? 'HUD' : 'Cluster') + ' sign: ' + signState(engine, k);
            once(R, st, () => ui.text(R, st));
            once(R + ':sizeText', P.target + ':' + size, () => ui.cells(R + '_SIZE', 0, { TextDescription: 'Size: ' + size + ' px' }));
            once(R + ':sizeStep', step, () => (slider && slider.setStepValue ? slider.setStepValue(step) : ui.cells(R + '_SIZE', 0, { Value: step })));
            once(R + ':pos', P.target + ':' + x + ',' + y, () => ui.text(R + '_POS', posText(x, y)));
            ['_SIZE', '_LEFT', '_RIGHT', '_UP', '_DOWN'].concat(k === 'hud' ? ['_KEEP'] : []).forEach((n) => once('en:' + R + n, live, () => ui.enabled(R + n, live)));
            const back = live && (x !== 0 || y !== 0);
            once('en:' + R + '_DEFAULT', back, () => ui.enabled(R + '_DEFAULT', back));
        }

        function render() {
            if (!ui.isVisible('MAIN')) return;
            const show = Math.max(0, SHOW.indexOf(s.get('show'))), over = Math.max(0, OVER.indexOf(String(s.get('overspeed'))));
            const nolim = Math.max(0, NOLIMIT.indexOf(s.get('noLimit')));
            const lim = limitText(engine);
            once('show', show, () => ui.selected('SL_SHOW', show));
            once('over', over, () => ui.selected('SL_OVER', over));
            once('nolim', nolim, () => ui.selected('SL_NOLIMIT', nolim));
            const cams = Math.max(0, CAMS.indexOf(s.get('cameras')));
            once('cams', cams, () => ui.selected('SL_CAMS', cams));
            const warningDistance=CAMERA_RANGES.indexOf(cameraRange(s.get('cameraDistance')));
            once('cameraDistance',warningDistance,()=>ui.selected('SL_CAMERA_DISTANCE',warningDistance));
            const audioMode=MODES.indexOf(soundMode(s)), audioVolume=VOLUMES.indexOf(soundVolume(s.get('cameraVolume')));
            once('cameraSound',audioMode,()=>ui.selected('SL_CAMERA_SOUND',audioMode));
            once('cameraVolume',audioVolume,()=>ui.selected('SL_CAMERA_VOLUME',audioVolume));
            once('limit', lim, () => ui.text('SL_LIMIT', lim));
            once('keep', !!s.get('hudKeep'), () => ui.checked('SL_HUD_KEEP', !!s.get('hudKeep')));
            once('map', mapText(engine), () => ui.text('SL_MAP', mapText(engine)));
            once('cameraData', cameraDataText(engine), () => ui.text('SL_CAM_DATA', cameraDataText(engine)));
            once('lufopInfo',engine.lufopInfo,()=>ui.text('SL_LUFOP_INFO','Lufop: '+engine.lufopInfo));
            const blitzerStatus=engine.blitzer.text(Date.now());
            once('blitzerLive',s.get('blitzerLive')===true,()=>ui.checked('SL_BLITZER_LIVE',s.get('blitzerLive')===true));
            once('blitzerStatus',blitzerStatus,()=>ui.text('SL_BLITZER_STATUS','Blitzer: '+blitzerStatus));
            once('lufopImport',engine.lufopImport,()=>ui.text('SL_LUFOP_IMPORT_STATUS',engine.lufopImport||'-'));
            once('lufopPotential',s.get('cameraPotential')===true,()=>ui.checked('SL_LUFOP_POTENTIAL',s.get('cameraPotential')===true));
            once('lufopParked',engine.pair.parked(),()=>ui.enabled('SL_LUFOP_IMPORT',engine.pair.parked()));
            const cam=engine.camera, cameraSource=cam?'Camera: '+(cam.source||'OSM')+(cam.kind?' / '+cam.kind:'')+(cam.potential?' / possible':''):'Camera: -';
            once('cameraSource',cameraSource,()=>ui.text('SL_CAM_SOURCE',cameraSource));
            once('road', roadText(engine), () => ui.text('SL_ROAD', roadText(engine)));
            const mode=Math.max(0,SOURCES.indexOf(s.get('dataSource')));
            once('dataSource',mode,()=>ui.selected('SL_SOURCE',mode));
            const tt=engine.tomtom;
            const status='TomTom: '+(mode===0?'Offline mode':tt.status);
            const net='DNS: '+tt.dns+' / TLS: '+tt.tls+' / HTTP: '+tt.http;
            const counts='Attempts: '+tt.count+' / HTTP: '+tt.httpCount+' / Errors: '+tt.networkErrors+' / Limits: '+tt.okCount;
            const coverage='Coverage: '+(engine.coverage.join(', ') || 'none');
            const installed='Installed: '+(engine.meta ? engine.meta.region : 'none');
            const scan=engine.matcher && engine.matcher.scan;
            const match=scan?'Segments: '+scan.nearby+' near / '+scan.accepted+' accepted / nearest '+(scan.nearest===null?'-':Math.round(scan.nearest)+' m'):'Segments: -';
            const f=engine.fix;
            const gpsPos=f?'Position: '+f.lat.toFixed(5)+', '+f.lon.toFixed(5):'Position: -';
            [['SL_TT_NET',net],['SL_TT_COUNTS',counts],['SL_MAP_COVERAGE',coverage],['SL_MAP_INSTALLED',installed],['SL_MAP_MATCH',match],['SL_GPS_POS',gpsPos]].forEach(row=>once(row[0],row[1],()=>ui.text(row[0],row[1])));
            once('qrAllowed',engine.pair.parked(),()=>ui.enabled('SL_QR_SHOW',engine.pair.parked()));
            once('ttStatus',status,()=>ui.text('SL_TT_STATUS',status));
            const keyStatus='API key: '+(engine.tomtom.key?'Configured':'Not configured');
            once('ttKey',keyStatus,()=>ui.text('SL_TT_KEY',keyStatus));
            if (enteredKey && !engine.pair.parked()) resetEntry();
            once('manualCount', enteredKey.length + '|' + manualStatus, () => ui.text('SL_KEY_COUNT', 'Entered: ' + enteredKey.length + ' characters' + (manualStatus ? ' / ' + manualStatus : '')));
            once('manualChar', selectedChar, () => ui.selected('SL_KEY_CHAR', KEY_CHARS.indexOf(selectedChar)));
            const pairStatus=engine.pair.status, pairCode=engine.pair.code
                ? engine.pair.code.slice(0,16).toUpperCase() : 'Secure pairing - internet required';
            const pairCode2=engine.pair.code ? engine.pair.code.slice(16).toUpperCase() : '-';
            once('pairStatus',pairStatus,()=>ui.text('SL_TT_PHONE',pairStatus));
            once('pairCode',pairCode,()=>ui.text('SL_TT_CODE',pairCode));
            once('pairCode2',pairCode2,()=>ui.text('SL_TT_CODE2',pairCode2));
            const link = engine.pair.code && engine.pair.active ? engine.pair.url : '';
            const rows = pairingLinkRows(link);
            const fields = ['SL_TT_LINK', 'SL_TT_LINK_HELP'].concat([1,2,3,4,5].map(i => 'SL_TT_LINK_' + i));
            const values = [link, 'Fallback link: join the next lines without spaces'].concat(rows);
            fields.forEach((id, i) => {
                const value = link ? values[i] || '' : '';
                once(id + ':text', value, () => ui.text(id, value || '-'));
                once(id + ':visible', !!value, () => ui.visible(id, !!value));
            });
            const phonePage = engine.pair.code && engine.pair.active ? 'https://seampl.github.io/idrive7-custom-apps/speed-limit.html' : '';
            once('phonePage', phonePage, () => ui.text('SL_TT_PAGE',phonePage || '-'));
            once('phonePageVisible', !!phonePage, () => ui.visible('SL_TT_PAGE',!!phonePage));
            const gps=engine.fix?'GPS: '+engine.fix.source+' / '+Math.round(engine.fix.age/1000)+' s old':'GPS: no fresh position';
            once('gps',gps,()=>ui.text('SL_GPS',gps));
            once('log', s.get('driveLog') !== false, () => ui.checked('SL_LOG', s.get('driveLog') !== false));
            renderPlace('cluster');
            renderPlace('hud');
        }

        // the HMI moves a drop-down's choice and the slider itself: only the setting follows
        ui.onClick('SL_PREVIEW_CAM', () => engine.previewSign({limit:80, camera:'350 m'}));
        ui.onClick('SL_PREVIEW_CAM_WET', () => engine.previewSign({limit:120, conditional:{limit:100,plate:'WET'}, camera:'350 m'}));
        ui.onClick('SL_PREVIEW_NONE', () => engine.previewSign({limit:null, unlimited:true}));
        ui.onClick('SL_PREVIEW_WET', () => engine.previewSign({limit:120, conditional:{limit:100, plate:'WET'}}));
        ui.onClick('SL_PREVIEW_TIME', () => engine.previewSign({limit:50, conditional:{limit:30, plate:'22:00-06:00'}}));
        ui.onClick('SL_SHOW', (ev) => { const v = SHOW[ev.row]; if (v) { done.show = ev.row; s.set('show', v); } });
        ui.onClick('SL_OVER', (ev) => { const v = OVER[ev.row]; if (v != null) { done.over = ev.row; s.set('overspeed', v); } });
        ui.onClick('SL_NOLIMIT', (ev) => { const v = NOLIMIT[ev.row]; if (v) { done.nolim = ev.row; s.set('noLimit', v); } });
        ui.onClick('SL_CAMS', (ev) => { const v = CAMS[ev.row]; if (v) { done.cams = ev.row; s.set('cameras', v); } });
        ui.onClick('SL_CAMERA_DISTANCE',ev=>{const d=CAMERA_RANGES[ev.row];if(d)s.set('cameraDistance',d);});
        ui.onClick('SL_CAMERA_SOUND',ev=>{const m=MODES[ev.row];if(!m)return;if(m==='off')s.set('cameraSound',false);else {s.set('cameraSoundType',m);s.set('cameraSound',true);}});
        ui.onClick('SL_CAMERA_VOLUME',ev=>{const v=VOLUMES[ev.row];if(v)s.set('cameraVolume',v);});
        ui.onClick('SL_BLITZER_LIVE',()=>s.set('blitzerLive',s.get('blitzerLive')!==true));
        ui.onClick('SL_LUFOP_POTENTIAL',()=>s.set('cameraPotential',s.get('cameraPotential')!==true));
        ui.onClick('SL_LUFOP_IMPORT',()=>{engine.importLufop();render();});
        ui.onClick('SL_HUD_KEEP', () => { if (on(placeOf('hud'))) s.set('hudKeep', !s.get('hudKeep')); });
        ui.onClick('SL_SOURCE',ev=>{const v=SOURCES[ev.row];if(v)s.set('dataSource',v);});
        ui.onClick('SL_TT_CONFIG',()=>{
            if (!engine.pair.parked()) { engine.pair.status='Stop car first (speed must be available)'; render(); return; }
            engine.pair.open(true); render();
        });
        ui.onClick('SL_TT_TEXT_PAIR',()=>{engine.pair.open(true);render();});
        ui.onClick('SL_TT_CANCEL',()=>{engine.pair.close();render();});
        const manual = fn => ev => {
            if (!engine.pair.parked()) { resetEntry(); manualStatus = 'Stop car first'; render(); return; }
            fn(ev || {}); render();
        };
        ui.onClick('SL_KEY_CHAR', manual(ev => { if (Number.isInteger(ev.row) && KEY_CHARS[ev.row]) selectedChar = KEY_CHARS[ev.row]; }));
        ui.onClick('SL_KEY_ADD', manual(() => { if (enteredKey.length < 128) enteredKey += selectedChar; manualStatus = ''; }));
        ui.onClick('SL_KEY_DEL', manual(() => { enteredKey = enteredKey.slice(0, -1); manualStatus = ''; }));
        ui.onClick('SL_KEY_CLEAR', manual(resetEntry));
        ui.onClick('SL_USB_IMPORT', manual(() => {
            try {
                engine.tomtom.save(readUsbKey());
                s.set('dataSource', 'hybrid');
                resetEntry(); manualStatus = 'USB key saved';
                engine.tomtom.tick(engine.fix, engine.speed, engine.res && engine.res.way, Date.now());
            } catch (e) { manualStatus = ['USB unreadable','Invalid USB key file','Invalid USB key format','Multiple different USB keys','tomtom-key.txt not found'].indexOf(e.message) >= 0 ? e.message : 'USB import failed'; }
        }));
        ui.onClick('SL_KEY_SAVE', manual(() => {
            if (!validKey(enteredKey)) { manualStatus = 'Invalid key format'; return; }
            try {
                engine.tomtom.save(enteredKey);
                s.set('dataSource', 'hybrid');
                resetEntry(); manualStatus = 'Saved';
            } catch (e) { manualStatus = 'Could not save key'; }
        }));
        ui.onClick('SL_TT_TEST',()=>{
            if(engine.pair.parked()&&engine.tomtom.key&&s.get('dataSource')!=='osm'){
                engine.tomtom.force();engine.tomtom.tick(engine.fix,engine.speed,engine.res&&engine.res.way,Date.now());
            }
            render();
        });
        ui.onClick('SL_LOG', () => s.set('driveLog', s.get('driveLog') === false));
        ui.onClick('SL_QR_SHOW', () => { if (engine.pair.parked()) ui.open('SL_QR'); });

        ['hud', 'cluster'].forEach((k) => {
            const R = k === 'hud' ? 'SL_HUD' : 'SL_CL', slider = sliders[k];
            if (slider && slider.on) slider.on('changed', (step) => { const P = placeOf(k), v = P.sizes[step]; if (v && on(P)) { done[R + ':sizeStep'] = step; s.set(P.size, v); } });
            const move = (dx, dy) => () => {
                const P = placeOf(k);
                if (!on(P)) return;
                const B = room(P, s), x = Number(s.get(P.x)) || 0, y = Number(s.get(P.y)) || 0;
                const nx = Math.round(Math.max(B.x0, Math.min(B.x1, x + dx * P.step))), ny = Math.round(Math.max(B.y0, Math.min(B.y1, y + dy * P.step)));
                if (nx !== x) s.set(P.x, nx);
                if (ny !== y) s.set(P.y, ny);
            };
            ui.onClick(R + '_LEFT', move(-1, 0));
            ui.onClick(R + '_RIGHT', move(1, 0));
            ui.onClick(R + '_UP', move(0, -1));
            ui.onClick(R + '_DOWN', move(0, 1));
            ui.onClick(R + '_DEFAULT', () => { const P = placeOf(k); if (s.get(P.x)) s.set(P.x, 0); if (s.get(P.y)) s.set(P.y, 0); });
        });
        s.onChange(render);
        // the status rows: at most once a second, and only while the page is open
        let timer = null;
        engine.onChange(() => {
            if (timer || !ui.isVisible('MAIN')) return;
            timer = setTimeout(() => { timer = null; render(); }, 1000);
        });
        ui.onVisible((name, v) => { if (name === 'MAIN' && v) { Object.keys(done).forEach((k) => delete done[k]); render(); } else if (name === 'MAIN' && !v) { resetEntry(); engine.stopPreview(); if (engine.pair.code) engine.pair.close(); } });
        setupPairScreen(ctx, engine);
        qrScreen(ctx, engine);
        try { require('./audio_test_screen').setup(ctx,engine.cameraSound); }
        catch (e) { ctx.log.warn('Audio test setup: ' + String(e.message || e)); }
        render();

    },
});

function setupPairScreen(ctx, engine) {
    const { ui } = ctx;
    const qr = require('./qr');
    let cachedUrl = '', matrix = null;
    const draw = () => {
        const p = engine.pair;
        const cv = new (require('./kit/canvas').Canvas)(1600, 520);
        cv.clear('#10151b');
        if (p.url !== cachedUrl) {
            cachedUrl = p.url;
            matrix = null;
            if (cachedUrl) {
                try { matrix = qr.encode(Buffer.from(cachedUrl, 'utf8'), { ecl: 'M' }); }
                catch (e) { ctx.log.warn('pair screen: QR encoding failed'); }
            }
        }
        if (matrix) {
            const n = matrix.size + 8, k = Math.floor(440 / n), size = k * n;
            const ox = 44, oy = Math.floor((520 - size) / 2);
            cv.fillRect(ox, oy, size, size, '#ffffff');
            for (let y = 0; y < matrix.size; y++) {
                for (let x = 0; x < matrix.size; x++) {
                    if (matrix.get(x, y)) cv.fillRect(ox + (x + 4) * k, oy + (y + 4) * k, k, k, '#000000');
                }
            }
        }
        const x = matrix ? 550 : 70;
        const lines = matrix
            ? ['Scan with your phone camera.', 'Select Custom API and paste the TomTom key.', 'Keep this screen open. Expires in 3 minutes.']
            : [p.url ? 'QR unavailable. Try again.' : p.status, 'Alternatively enter the API key manually in the main menu.'];
        cv.text('TomTom API key', x, 95, 48, '#ffffff', { font: 'bold', literal: true });
        lines.forEach((line, i) => cv.text(line, x, 175 + i * 58, 31, '#d7e1ed', { literal: true }));
        if (ui._invalidate) ui._invalidate();
        return ui.image('SL_PAIR_GFX', cv);
    };
    const refresh = () => Promise.resolve().then(draw).catch(() => ctx.log.warn('pair screen: draw failed'));
    let resend = null;
    const stopResend = () => { if (resend) clearTimeout(resend); resend = null; };
    const repeat = () => { if (!ui.isVisible('SL_PAIR')) return; refresh(); resend = setTimeout(repeat, 2000); };
    ui.onVisible((name, visible) => {
        if (name !== 'SL_PAIR') return;
        if (visible) { stopResend(); repeat(); }
        else {
            stopResend();
            cachedUrl = ''; matrix = null;
            if (engine.pair.active) engine.pair.close();
        }
    });
    ui.onClick('SL_PAIR_BACK', () => { engine.pair.close(); ui.close('SL_PAIR'); });
    ui.onClick('SL_PAIR_RETRY', () => { engine.pair.open(); refresh(); });

}

/* ---------- the QR screen: the app's log as codes to photograph (qrlog.js), for a report without SSH ----------
 * Made when it opens (the log read, compressed and cut into codes; a report line written first: version, map,
 * corrections, settings), a code drawn when it is shown; the picture is dropped when the screen closes. */
function qrScreen(ctx, engine) {
    const { ui, settings: s, log } = ctx;
    const Q = require('./qrlog'), qr = require('./qr'), { Canvas } = require('./kit/canvas');
    const file = path.join(ctx.dataDir || '.', APP_ID + '.log');
    const st = { size: 'medium', page: 0, list: null, cv: null, timer: null, n: 0 };
    const load = () => {
        st.list = Q.pages(Q.logText(file), st.size, APP_ID + ' ' + ((ctx.spec && ctx.spec.version) || ''));
        st.page = Math.min(st.page, st.list.length - 1);
    };
    // The picture is sent again while the screen is open: the HMI drops an image set while its page is still
    // opening (the app's other screens draw in a loop, so the next frame covers it; this one is drawn once).
    // 0.4, 1.2 and 3 s after a code is drawn, then every 5 s; nothing once the screen is closed.
    const AGAIN = [400, 800, 1800], EVERY = 5000;
    const stop = () => { if (st.timer) { clearTimeout(st.timer); st.timer = null; } };
    const resend = () => {
        st.timer = null;
        if (!st.cv || !ui.isVisible('SL_QR')) return;
        if (!engine.pair.parked()) { ui.close('SL_QR'); return; }
        if (ui._invalidate) ui._invalidate();          // the same picture: pushed anyway (the kit skips an unchanged one)
        ui.image('SL_QR_GFX', st.cv);
        st.timer = setTimeout(resend, AGAIN[st.n++] || EVERY);
    };
    const show = () => {
        if (!st.list || !ui.isVisible('SL_QR')) return;
        const cv = st.cv || (st.cv = new Canvas(1600, 520)), q = qr.encode(st.list[st.page], { version: Q.SIZES[st.size].version, ecl: 'L' });
        Q.drawCode(cv, q, { page: st.page + 1, pages: st.list.length, size: Q.SIZES[st.size].label });
        ui.text('SL_QR_TITLE', 'Log: code ' + (st.page + 1) + ' of ' + st.list.length);
        ui.enabled('SL_QR_PREV', st.page > 0);
        ui.enabled('SL_QR_NEXT', st.page < st.list.length - 1);
        stop();
        st.n = 0;
        resend();
    };
    ui.onVisible((name, v) => {
        if (name !== 'SL_QR') return;
        if (!v) { stop(); st.list = null; st.cv = null; return; }
        if (!engine.pair.parked()) { ui.close('SL_QR'); return; }
        const m = engine.meta || {}, keys = ['show', 'overspeed', 'noLimit', 'cameras', 'untagged', 'hudKeep', 'hudSize', 'clusterSize'];
        log.info('report: ' + APP_ID + ' ' + ((ctx.spec && ctx.spec.version) || '') + ', map ' + (m.data || '-') + ' (' + (m.pieces || 0) + ' pieces), ' +
            engine.fixes.count + ' corrections, ' + (engine.active ? 'on' : 'idle') + ', ' + keys.map((k) => k + '=' + s.get(k)).join(' '));
        const tt=engine.tomtom;
        log.info('report: map=' + engine.mapState + ' coverage=' + engine.coverage.join(',') + ' installed=' + (m.region || '-') + ' source=' + s.get('dataSource') + ' TomTom=' + tt.status + ' DNS=' + tt.dns + ' TLS=' + tt.tls + ' HTTP=' + tt.http + ' attempts=' + tt.count + ' responses=' + tt.httpCount + ' errors=' + tt.networkErrors);
        engine.logFixes();
        st.page = 0;
        load();
        show();
    });
    ui.onClick('SL_QR_BACK', () => ui.close('SL_QR'));
    ui.onClick('SL_QR_PREV', () => { if (st.list && st.page > 0) { st.page--; show(); } });
    ui.onClick('SL_QR_NEXT', () => { if (st.list && st.page < st.list.length - 1) { st.page++; show(); } });
    ui.onClick('SL_QR_SIZE', () => { st.size = Q.ORDER[(Q.ORDER.indexOf(st.size) + 1) % Q.ORDER.length]; st.page = 0; load(); show(); ui.text('SL_QR_SIZE', 'Size: ' + Q.SIZES[st.size].label); });
}
