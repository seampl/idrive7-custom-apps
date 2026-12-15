'use strict';
const crypto = require('crypto');
const { validKey } = require('./tomtom');

const PAGE = 'https://seampl.github.io/idrive7-custom-apps/speed-limit.html';
const PREFIX = 'bmw_copilot_';
const TTL = 180000;

function sessionFromCode(code) {
    if (!/^[0-9a-f]{32}$/.test(code)) throw Error('Invalid pairing code');
    const hash = label => crypto.createHash('sha256').update('speed-limit/' + label + '/' + code).digest('hex');
    return { channel: PREFIX + hash('channel').slice(0, 24), secret: hash('key') };
}

function pairingLinkRows(url) {
    return typeof url === 'string' && url ? url.match(/.{1,36}/g) : [];
}

class PhonePair {
    constructor(save, changed, parked, log, deps) {
        this.save = save;
        this.changed = changed;
        this.parked = parked;
        this.log = log || { info() {}, warn() {} };
        this.deps = deps || null;
        this.active = false;
        this.status = 'Closed';
        this.url = '';
        this.code = '';
        this.stream = null;
        this.timer = null;
        this.session = null;
    }

    close(status) {
        this.active = false;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        if (this.stream) this.stream.stop();
        this.stream = null;
        this.session = null;
        this.url = '';
        this.code = '';
        this.status = status || 'Closed';
        this.changed();
    }

    open(withCode) {
        this.close();
        if (!this.parked()) {
            this.status = 'Stop car first (speed must be available)';
            this.changed();
            return false;
        }
        try {
            const deps = this.deps || {
                link: require('./kit/link_crypto'),
                RelayStream: require('./kit/relay_stream').RelayStream,
                tls: require('./kit/tls_dates')
            };
            this.code = withCode === true ? crypto.randomBytes(16).toString('hex') : '';
            const keys = this.code ? sessionFromCode(this.code) : {
                channel: PREFIX + crypto.randomBytes(12).toString('hex'),
                secret: crypto.randomBytes(32).toString('hex')
            };
            const session = Object.assign(keys, { fresh: new deps.link.Freshness() });
            this.session = session;
            this.active = true;
            this.url = PAGE + '?channel=' + session.channel + '#k=' + session.secret;
            this.status = this.code ? 'Enter both code lines on phone (3 min)' : 'Scan QR and enter your TomTom key';
            this.stream = new deps.RelayStream({ get: deps.tls && deps.tls.get, log: this.log });
            this.stream.start(session.channel, 'all', item => {
                if (!this.active || this.session !== session) return;
                if (!this.parked()) { this.close('Car moving or speed unknown'); return; }
                if (!item || typeof item.message !== 'string' || item.message.length > 8192) return;
                let wire;
                try { wire = JSON.parse(item.message); } catch (e) { return; }
                if (!wire || wire.type !== 'copilot_encrypted') return;
                const msg = deps.link.openFromPhone(session.secret, wire);
                if (!msg || !session.fresh.accept(msg, wire, item.time)) return;
                if (msg.mode !== 'custom_api' || !validKey(msg.apiKey)) return;
                try { this.save(msg.apiKey); }
                catch (e) { this.status = 'Could not save API key'; this.changed(); return; }
                this._ack(deps, session);
                this.close('Key saved - TomTom + OSM');
            });
            this.timer = setTimeout(() => {
                if (this.session === session) this.close('Pairing expired');
            }, TTL);
            if (this.timer.unref) this.timer.unref();
            this.changed();
            return true;
        } catch (e) {
            this.close('Could not start secure pairing');
            return false;
        }
    }

    _ack(deps, session) {
        if (!deps.tls) return;
        try {
            const wire = deps.link.sealForPhone(session.secret, 'copilot_car', { type: 'pair_ack' });
            const req = deps.tls.request({ hostname: 'ntfy.sh', port: 443, path: '/' + session.channel, method: 'POST', timeout: 5000,
                headers: { 'Content-Type': 'application/json' } }, res => res.resume());
            req.on('error', () => {});
            req.on('timeout', () => req.destroy());
            req.end(JSON.stringify(wire));
        } catch (e) {}
    }
}

module.exports = { PhonePair, PAGE, sessionFromCode, pairingLinkRows };
