'use strict';
const path = require('path');
const fs = require('fs');
const { LimitPack, merc } = require('./limitpack');
const STRIDE = 4294967296;
const REGIONS = [
    ['alsace', 'Alsace'],
    ['franche-comte-trip', 'Franche-Comte trip'],
    ['switzerland-west', 'Western Switzerland'],
    ['alps-north', 'Northern French Alps']
];

class RegionalPack {
    constructor(dir, open, regions) {
        this.open = open || LimitPack.open;
        this.maps = (regions || REGIONS.filter((r,i) => i === 0 || fs.existsSync(path.join(dir,r[0]+'.pack')))).map((region) => {
            const file = path.join(dir, region[0] + '.pack');
            const p = this.open(file);
            try {
                if (p.meta.region !== region[1] + ' (explicit limits only)' || !p.count) throw new Error('Invalid map: ' + file);
                const b = p.meta.bbox, lo = merc(b[0], b[1]), hi = merc(b[2], b[3]);
                return { file, label: region[1], meta: p.meta, bounds: [lo[0], lo[1], hi[0], hi[1]], pack: null };
            } finally { p.close(); }
        });
        this.meta = { region: this.maps.map(m => m.label).join(', '), cameraCounts: this.maps.reduce((out,m) => {out[m.label] = Number(m.meta.cameras) || 0; return out;}, {}) };
        this.pl = !regions && fs.existsSync(path.join(dir,'poland.pack')) ? new (require('./poland').Poland)(path.join(dir,'poland.pack')) : null;
        if(this.pl)this.meta.region='Polska, '+this.meta.region;
        this.cameras = { n: 0, x: [], y: [], dir: [], ms: [] };
    }
    _covers(m, x, y, margin) {
        const b = m.bounds, r = margin || 0;
        return x >= b[0]-r && x <= b[2]+r && y >= b[1]-r && y <= b[3]+r;
    }
    covers(x,y,r) { return !!(this.pl && this.pl.covers(x,y,r)) || this.maps.some((m) => this._covers(m,x,y,r)); }
    regionsAt(x,y) { return this.maps.filter(m => this._covers(m,x,y,0)).map(m => m.label).concat(this.pl ? this.pl.regionsAt(x,y):[]); }
    _get(i) {
        const m = this.maps[i];
        if (!m) throw new Error('Unknown map index');
        if (!m.pack) m.pack = this.open(m.file);
        return m.pack;
    }
    _close(m) { if (m.pack) { m.pack.close(); m.pack = null; } }
    close() { if(this.pl)this.pl.close(); this.maps.forEach((m) => this._close(m)); }
    near(x,y,r) {
        const ids = [];
        this.maps.forEach((m,i) => {
            if (!this._covers(m,x,y,r)) { this._close(m); return; }
            const p = this._get(i);
            p.near(x,y,r).forEach((id) => ids.push(i*STRIDE+id));
        });
        return this.pl ? ids.concat(this.pl.near(x,y,r)):ids;
    }
    piece(id) {
        if(this.pl && id>=100*STRIDE)return this.pl.piece(id);
        const i = Math.floor(id/STRIDE);
        const p = this._get(i).piece(id%STRIDE);
        p.id = id;
        return p;
    }
    points(id,piece) {
        if(this.pl && id>=100*STRIDE)return this.pl.points(id,piece);
        return this._get(Math.floor(id/STRIDE)).points(id%STRIDE,piece);
    }
    camerasFor(id) { if(this.pl && id>=100*STRIDE)return this.pl.camerasFor(id); return this._get(Math.floor(id/STRIDE)).cameras; }
    regionOf(id) {
        if(this.pl && id>=100*STRIDE)return "Polska";
        const m = this.maps[Math.floor(id/STRIDE)];
        return m ? m.label : null;
    }
    describe() { return this.meta.region; }
}
module.exports = { RegionalPack, REGIONS };
