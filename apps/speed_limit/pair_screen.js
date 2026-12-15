'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const qr = require('./qr');

function pairPng(url, Canvas) {
    const matrix = qr.encode(Buffer.from(url, 'utf8'), { ecl: 'M' });
    const k = Math.max(1, Math.floor(400 / (matrix.size + 8)));
    const side = (matrix.size + 8) * k;
    const cv = new Canvas(side, side);
    cv.clear('#ffffff');
    for (let y = 0; y < matrix.size; y++) {
        for (let x = 0; x < matrix.size; x++) {
            if (matrix.get(x, y)) cv.fillRect((x + 4) * k, (y + 4) * k, k, k, '#000000');
        }
    }
    return cv.png();
}

function setupPairScreen(ctx, engine, deps) {
    const ui = ctx.ui, pair = engine.pair;
    const Canvas = deps && deps.Canvas || require('./kit/canvas').Canvas;
    const root = deps && deps.root || (fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir());
    let dir = null, file = null, shown = '', status = '', timer = null, active = false;
    let chain = Promise.resolve();
    const warn = () => ctx.log.warn('TomTom QR: HMI resource update failed');
    const remove = async (rb, f) => {
        if (!f) return;
        try { await rb.destroyResourceHandles([f]); } catch (e) {}
        try { fs.unlinkSync(f); } catch (e) {}
    };
    const cleanup = async () => {
        const rb = ui.rhmi.getResourceBundle();
        await remove(rb, file);
        file = null;
        shown = '';
        if (dir) { try { fs.rmdirSync(dir); } catch (e) {} dir = null; }
    };
    const render = async () => {
        if (!active) { await cleanup(); return; }
        if (!pair.parked() && pair.active) pair.close('Stop car first');
        const url = pair.active ? pair.url : '';
        const msg = pair.status;
        if (msg !== status) { status = msg; await ui.text('SL_PAIR_STATUS', msg); }
        if (!url) {
            await ui.visible('SL_PAIR_GFX', false);
            await cleanup();
            return;
        }
        if (shown === url) return;
        if (!dir) {
            dir = fs.mkdtempSync(path.join(root, 'speed_limit_qr_'));
            fs.chmodSync(dir, 0o755);
        }
        const next = path.join(dir, crypto.randomBytes(12).toString('hex') + '.png');
        const rb = ui.rhmi.getResourceBundle();
        try {
            fs.writeFileSync(next, pairPng(url, Canvas), { mode: 0o644 });
            fs.chmodSync(next, 0o644);
            await rb.createResourceHandles([next]);
            if (!active || !pair.active || pair.url !== url) { await remove(rb, next); return; }
            await ui.comp('SL_PAIR_GFX').setValue(0, 'Graphic', next, 'ResourceId');
            await ui.rhmi.flush();
            await ui.visible('SL_PAIR_GFX', true);
            await remove(rb, file);
            file = next;
            shown = url;
        } catch (e) {
            await remove(rb, next);
            throw e;
        }
    };
    const queue = () => { chain = chain.then(render).catch(warn); return chain; };
    const stop = () => {
        active = false;
        if (timer) clearInterval(timer);
        timer = null;
        if (pair.active) pair.close();
        queue();
    };
    ui.onVisible((name, visible) => {
        if (name !== 'SL_PAIR') return;
        if (!visible) { stop(); return; }
        active = true;
        status = '';
        queue();
        if (!timer) timer = setInterval(queue, 1000);
    });
    ui.onClick('SL_PAIR_RETRY', () => { pair.open(); return queue(); });
    ui.onClick('SL_PAIR_BACK', () => { stop(); return ui.close('SL_PAIR'); });
    return { refresh: queue, stop };
}

module.exports = { setupPairScreen, pairPng };
