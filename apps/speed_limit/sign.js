'use strict';
/**
 * sign.js - the speed limit sign. Node 8.
 *
 *   drawSign(60, { size: 96, inferred, over, camera: '350 m' })  -> { w, h, px (straight-alpha RGBA Buffer), key }
 *   paintSign(surface, cx, cy, r, 60, { inferred, over })  on a kit canvas.js Canvas or record.js Recorder (the page)
 *
 * The European sign: a white disc, a red ring, the limit in black. A limit that is only the road's default (no
 * limit tagged on the map) has a grey ring and a grey dot under the number, so it reads as a guess. Over the limit
 * (the threshold set): the disc turns red and the number white. No limit known (limit null): three dashes in a grey
 * ring, as BMW's Speed Limit Info shows then. A speed camera ahead (opts.camera, its distance): a pill tucked behind
 * the sign's right edge, as one with it: a camera and the distance, white like the disc (red when over the limit);
 * the picture is then wider than tall, the sign at its left. Outside the shapes everything is transparent (on the
 * HUD, black and transparent are both see-through).
 */
const { Canvas, ScaledCanvas } = require('./kit/canvas');

const AMBER = '#f6b94a';
const RED = '#c51e2b', GREY = '#8a9099', WHITE = '#ffffff', BLACK = '#111111';

function paintSign(c, cx, cy, r, limit, opts) {
    const o = opts || {};
    if (o.unlimited) {
        c.circle(cx, cy, r, WHITE);
        c.arc(cx, cy, r * 0.96, r, 0, 360, '#5d6064');
        for (let i = -2; i <= 2; i++) {
            const offset = i * r * 0.28, half = Math.sqrt(r * r * 0.82 - offset * offset), q = Math.SQRT1_2;
            c.line(cx + (offset-half)*q, cy + (offset+half)*q, cx + (offset+half)*q, cy + (offset-half)*q, r * 0.115, '#44474b');
        }
        return;
    }
    if (!limit) {
        // no limit known (as BMW's Speed Limit Info): the sign with three dashes, grey ring (not a sign on the road)
        c.circle(cx, cy, r, WHITE);
        c.arc(cx, cy, r * 0.8, r, 0, 360, GREY);
        const w = r * 0.3, h = Math.max(2, r * 0.13), gap = r * 0.09, x0 = cx - (3 * w + 2 * gap) / 2;
        for (let i = 0; i < 3; i++) c.fillRect(x0 + i * (w + gap), cy - h / 2, w, h, BLACK);
        return;
    }
    if (o.over) {
        c.circle(cx, cy, r, RED);
        c.arc(cx, cy, r * 0.8, r * 0.86, 0, 360, WHITE);
    } else {
        c.circle(cx, cy, r, WHITE);
        c.arc(cx, cy, r * 0.82, r, 0, 360, o.inferred ? GREY : RED);
    }
    const t = String(limit), maxSize = r * (t.length >= 3 ? 1.02 : 1.25);
    const style = {literal:true, font:'gear', align:'center'};
    const width = c.textWidth(t, maxSize, style);
    const sz = width > r * 1.53 ? maxSize * r * 1.53 / width : maxSize;
    c.text(t, cx, cy + sz * 0.36, sz, o.over ? WHITE : BLACK, style);
    if (o.inferred && !o.over) c.circle(cx, cy + r * 0.56, Math.max(2, r * 0.07), GREY);
}

/** A camera (body, lens, the flash on top) centred at cx, cy, s wide, in colour col on a background bg. */
function camGlyph(c, cx, cy, s, col, bg) {
    const w = s, h = s * 0.62, x = cx - w / 2, y = cy - h / 2 + s * 0.06;
    c.roundRect(x + w * 0.16, y - s * 0.14, w * 0.3, s * 0.18, s * 0.05, col);
    c.roundRect(x, y, w, h, s * 0.12, col);
    c.circle(cx, y + h / 2, h * 0.34, bg);
    c.circle(cx, y + h / 2, h * 0.2, col);
}

/** The pill's parts for a sign of this size: its height, the glyph's width, the text's size and where they start. */
function pill(size) {
    const h = Math.round(size * 0.64), g = h * 0.62;
    return { h, y: Math.round((size - h) / 2), x: Math.round(size * 0.5), g, gx: size + 2 + g * 0.55, ts: h * 0.5 };
}
let measure = null;
/** The width of the picture: the sign alone, or with the camera pill (one width for every distance: sized for the
 * three-digit distance, expanding only for a wider label). */
function signWidth(size, camera) {
    if (!camera) return size;
    const P = pill(size);
    if (!measure) measure = new Canvas(1, 1);
    const opts={literal:true,font:'bold'}, text=String(camera);
    const tw=Math.max(measure.textWidth(text.charAt(0)==='?'?'? 888 m':'888 m',P.ts,opts),measure.textWidth(text,P.ts,opts));
    return Math.ceil(P.gx + P.g * 0.62 + 2 + tw + P.h * 0.38);
}

/** opts.pillLeft: the pill runs to the sign's left (the sign at the picture's right end), e.g. clear of the car's
 * arrow on the phone map. */
function signLayout(size, o) {
    const cameraW = signWidth(size, o.camera);
    const conditional = o.conditional;
    const base = !conditional || o.limit != null || o.unlimited;
    const side = base ? Math.round(size * 0.92) : size;
    const gap = Math.max(4, Math.round(size * 0.07));
    const plateH = Math.round(side * 0.36);
    const plateW = conditional ? Math.max(side, Math.ceil(measurePlate(conditional.plate, plateH))) : 0;
    const extra = conditional && base ? gap + plateW : 0;
    const width = base ? cameraW + extra : cameraW + plateW - size;
    const height = conditional ? Math.max(size, side + gap + plateH) : size;
    const left = !!(o.camera && o.pillLeft);
    const condLeft = !!(base && conditional && (o.camera || o.pillLeft));
    const mainX = (left ? cameraW - size / 2 : size / 2) + (condLeft ? extra : 0) + (!base ? (plateW-size)/2 : 0);
    const condX = !base ? mainX : condLeft ? plateW / 2 : cameraW + gap + plateW / 2;
    return {w:width, h:height + (o.preview ? Math.round(size*0.25) : 0), mainX, condX, base, side, gap, plateH, plateW, cameraW, left, height};
}

function measurePlate(text, height) {
    if (!measure) measure = new Canvas(1,1);
    return measure.textWidth(String(text), height*0.62, {literal:true,font:'bold'}) + height*0.35;
}

function drawSign(limit, opts) {
    const o = Object.assign({}, opts || {}, {limit});
    const size = Math.max(32, Math.round(o.size || 96)), scale = o.scale || 1, L = signLayout(size, o);
    const c = new ScaledCanvas(L.w, L.h, scale);
    const sx = L.mainX;
    if (o.camera) {
        const P = pill(size), fill = AMBER, ink = BLACK;
        const ts = {literal:true,font:'bold'}, text = String(o.camera);
        const offset = sx - (L.left ? L.cameraW-size/2 : size/2);
        if (L.left) {
            c.roundRect(offset+1, P.y, L.cameraW-P.x-1, P.h, P.h/2, fill);
            const gx = offset+L.cameraW-P.gx;
            camGlyph(c,gx,size/2,P.g,ink,fill);
            c.text(text,gx-P.g*0.62-2,size/2+P.ts*0.36,P.ts,ink,Object.assign({align:'right'},ts));
        } else {
            c.roundRect(offset+P.x,P.y,L.cameraW-P.x-1,P.h,P.h/2,fill);
            camGlyph(c,offset+P.gx,size/2,P.g,ink,fill);
            c.text(text,offset+P.gx+P.g*0.62+2,size/2+P.ts*0.36,P.ts,ink,ts);
        }
    }
    if (L.base) paintSign(c,sx,size/2,size/2-1.5,limit,o);
    if (o.conditional) {
        const S=o.conditional, x=L.condX, side=L.side, py=side+L.gap;
        paintSign(c,x,side/2,side/2-1.5,S.limit,{unlimited:S.unlimited});
        c.roundRect(x-L.plateW/2,py,L.plateW,L.plateH,2,WHITE);
        c.strokeRoundRect(x-L.plateW/2+1,py+1,L.plateW-2,L.plateH-2,2,1.3,BLACK);
        c.text(S.plate,x,py+L.plateH*0.72,L.plateH*0.62,BLACK,{literal:true,font:'bold',align:'center'});
    }
    if (o.preview) {
        c.roundRect(0,L.height,L.w,L.h-L.height,2,'#262626');
        c.text('TEST',L.w/2,L.h-3,(L.h-L.height)*0.72,WHITE,{literal:true,font:'bold',align:'center'});
    }
    const cv = c.canvas;
    return {w:cv.w,h:cv.h,px:Buffer.from(cv.d.buffer,cv.d.byteOffset,cv.d.length),
        key:JSON.stringify([limit,size,scale,!!o.unlimited,o.conditional||null,!!o.inferred,!!o.over,o.camera||'',L.left,!!o.preview])};
}

module.exports = { drawSign, paintSign, signWidth, signLayout };
