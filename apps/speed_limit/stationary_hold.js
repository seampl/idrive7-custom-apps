'use strict';
const { groundScale } = require('./limitpack');
const HOLD_MS = 8000;

function canHold(last, fix, speed, result, now) {
    if (!last || !Number.isFinite(speed) || speed < 0 || speed >= 2 || now - last.at >= HOLD_MS || now < last.at) return false;
    if (result && (result.state === 'match' || result.state === 'outside' || (result.way && result.way !== last.way))) return false;
    if (fix) {
        const dx = fix.x - last.x, dy = fix.y - last.y;
        if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.sqrt(dx * dx + dy * dy) * groundScale(last.y) > 15) return false;
    }
    return true;
}

module.exports = { canHold };
