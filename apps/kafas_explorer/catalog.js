'use strict';
const fs = require('fs');
const { DATA } = require('./capture_plan');
const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const MATCH = /traffic.?sign|road.?sign|speed.?limit|speed.?restriction|sign.?recogn|speed.?warning|speed.?info|verkehrszeichen|geschwindigkeits|ueberhol|überhol|overtak|no.?passing|right.?of.?way|vorfahrt|yield|stop.?sign|kafas|lane|spur|dass|driving.?assist|front.?vehicle|gap.?vehicle|object.?detect|functionalLibraryData|displaydata|cameraProxy|cameraPlayer|dasVideo|videoBuffer|calibrationInformationADFrontCameraMain|ArCamControl|DisplayEfficiencyTrainer|\bsli\b|\btsa\b|\btsr\b/i;

function members(db, ref, seen, depth) {
    if (!ref || depth > 5 || seen.indexOf(ref) >= 0) return [];
    const d = (db.datatypes || {})[ref];
    if (!d) return [];
    const trail = seen.concat(ref);
    if (d.type === 'typedef') return members(db, d.dataRef || d.baseType, trail, depth + 1);
    if (d.type === 'array') return members(db, d.elementDataRef, trail, depth + 1);
    if (d.type !== 'struct') return [];
    let out = members(db, d.extends, trail, depth + 1);
    (d.members || []).forEach(m => {
        if (!m.name) return;
        out.push(m.name);
        members(db, m.dataRef || m.typeRef, trail, depth + 1).forEach(n => out.push(m.name + '.' + n));
    });
    return out;
}

function scan(file) {
    const db = JSON.parse(fs.readFileSync(file || CATALOG, 'utf8'));
    const matches = [], inventory = [];
    Object.keys(db.interfaces || {}).sort().forEach(iface => {
        if (!/^de\.bmw\./.test(iface)) return;
        const service = db.interfaces[iface];
        const fields = service.fields || {};
        Object.keys(fields).sort().forEach(field => {
            const f = fields[field] || {};
            const item = { iface, field, get: !!(f.getter && f.getter.id), notify: !!f.notifier, dataRef: f.dataRef || null };
            inventory.push(item);
            const names = members(db, f.dataRef, [], 0);
            if (MATCH.test(iface + '.' + field + '.' + (f.dataRef || '')) || names.some(n => MATCH.test(n))) {
                matches.push(Object.assign({}, item, { members: names }));
            }
        });
    });
    const instances = db.instanceIDs && typeof db.instanceIDs === 'object' ? {} : null;
    if (instances) Object.keys(DATA).forEach(iface => {
        instances[iface] = Object.keys(db.instanceIDs[iface] || {}).sort();
    });
    return { path: file || CATALOG, inventory, matches, instances };
}
module.exports = { scan, members, MATCH, CATALOG };
