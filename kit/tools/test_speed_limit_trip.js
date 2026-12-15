'use strict';
const assert = require('assert');
const path = require('path');
const {RegionalPack, REGIONS}=require('../../apps/speed_limit/regional_pack');
const {Matcher}=require('../../apps/speed_limit/matcher');
const {Cameras}=require('../../apps/speed_limit/cameras');
const {LimitPack,merc,SRC}=require('../../apps/speed_limit/limitpack');
const fakeRegions=[['a','A'],['b','B']];
let opened=0;
const mk=(file)=>{
    const a=path.basename(file)==='a.pack', label=a?'A':'B', box=a?[0,0,1,1.1]:[0,0.9,1,2], x=merc(0.5,a?0.98:1.02)[0];
    const y=merc(0.5,1)[1];
    let closed=false;
    opened++;
    return {meta:{region:label+' (explicit limits only)',bbox:box},count:1,
      cameras:{n:1,x:[x],y:[y+100],dir:[0],ms:[a?50:80]},
      near:()=>{assert(!closed);return [0];},
      piece:()=>({id:0,way:a?1:2,cls:0,flags:0,limF:a?50:80,limB:a?50:80,src:SRC.NUM|(SRC.NUM<<2)}),
      points:()=>[x,y-100,x,y+100],
      close:()=>{if(!closed){opened--;closed=true;}}};
};
const p=new RegionalPack('.',mk,fakeRegions);
assert.strictEqual(opened,0);
const matcher=new Matcher(p,{defaults:{explicitOnly:true}});
const fix=(lon)=>{const a=merc(0.5,lon);return {x:a[0],y:a[1],heading:0,speed:30};};
let a=matcher.update(fix(0.98),1000);
assert.strictEqual(a.limit,50);assert.strictEqual(p.regionOf(a.piece),'A');
assert.strictEqual(new Cameras(p.camerasFor(a.piece)).update(fix(0.98),0,1000).ms,50);
let b=matcher.update(fix(1.02),2000);
assert.strictEqual(b.limit,80);assert.strictEqual(p.regionOf(b.piece),'B');
assert.strictEqual(new Cameras(p.camerasFor(b.piece)).update(fix(1.02),0,2000).ms,80);
assert.strictEqual(p.covers(0,0,0),true);
assert.deepStrictEqual(p.regionsAt(0,0),['A']);
assert.deepStrictEqual(p.regionsAt(1e8,1e8),[]);
assert.deepStrictEqual(p.regionsAt(...merc(0.5,1)),['A','B']);
const reverse=matcher.update(Object.assign(fix(0.98),{heading:90}),3000);
assert(matcher.scan.nearby>0);
assert.strictEqual(matcher.scan.accepted,0);
assert(matcher.scan.nearest>=0);
assert.strictEqual(p.covers(1e8,1e8,0),false);
p.close();assert.strictEqual(opened,0);
if(process.argv[2]){
    const dir=process.argv[2], regional=new RegionalPack(dir);
    const files = require('fs');
    const entries = REGIONS.filter(e => files.existsSync(path.join(dir,e[0]+'.pack')));
    if(process.argv[3]==='--all') assert.strictEqual(entries.length,REGIONS.length);
    assert(entries.length>=1 && entries[0][0]==='alsace');
    for(const entry of entries){
        const pack=LimitPack.open(path.join(dir,entry[0]+'.pack'));
        assert.strictEqual(pack.meta.region,entry[1]+' (explicit limits only)');
        assert(pack.count>0);
        if(process.argv[3]==='--all') assert.strictEqual(pack.meta.specialSigns,1);
        assert.strictEqual(pack.cameras.n,pack.cameras.x.length);
        assert.strictEqual(pack.cameras.n,pack.cameras.y.length);
        console.log(entry[1]+': '+pack.cameras.n+' camera entries');
        const m=new Matcher(regional,{defaults:{explicitOnly:true}});
        let known=0;
        for(let i=0;i<pack.count;i++){
            const q=pack.piece(i);
            if((q.src&3)!==SRC.NUM||q.limF<=0)continue;
            known++;
            if(known<=20){
                const pts=pack.points(i,q);
                const x=(pts[0]+pts[2])/2,y=(pts[1]+pts[3])/2;
                assert(regional.covers(x,y,0));
                assert(regional.near(x,y,50).length>0);
            }
        }
        assert(known>0);pack.close();
        console.log(entry[1]+': '+known+' explicitly tagged forward pieces');
    }
    regional.close();
}
console.log('PASS regional selection and matching');

const { canHold } = require('../../apps/speed_limit/stationary_hold');
const last = { limit: 30, way: 1, x: 0, y: 0, at: 1000 };
assert(canHold(last, null, 0, null, 3000));
assert(canHold(last, { x: 5, y: 0 }, 0, { state: 'hold', way: 1 }, 3000));
assert(!canHold(last, null, 2, null, 3000));
assert(!canHold(last, null, null, null, 3000));
assert(!canHold(last, null, 0, null, 9000));
assert(!canHold(last, { x: 20, y: 0 }, 0, null, 3000));
assert(!canHold(last, null, 0, { state: 'match', way: 1 }, 3000));
assert(!canHold(last, null, 0, { state: 'hold', way: 2 }, 3000));
assert(!canHold(last, null, 0, { state: 'outside' }, 3000));
console.log('PASS stationary limit hold');

const tt=require('../../apps/speed_limit/tomtom');
const pair=require('../../apps/speed_limit/phone_pair');
const gps={lat:48.578405,lon:7.725534,heading:90};
const sample={addresses:[{address:{speedLimit:'70.00KPH',routeNumbers:['M35','E25']},position:'48.578384,7.725491'}]};
assert.deepStrictEqual(tt.parseReply(sample,gps),{limit:70,road:'M35/E25'});
assert.strictEqual(tt.parseReply({addresses:[]},gps),null);
assert.strictEqual(tt.parseReply({addresses:[{address:{speedLimit:'70.00MPH'},position:sample.addresses[0].position}]},gps),null);
assert.strictEqual(tt.parseReply(sample,{lat:49,lon:7}),null);
const reply={fix:gps,at:1000,way:1,limit:70};
assert(tt.reusable(reply,gps,30,1,6000));
assert(!tt.reusable(reply,gps,30,2,6000));
assert(!tt.reusable(reply,Object.assign({},gps,{heading:180}),30,1,6000));
assert(!tt.reusable(reply,gps,30,1,14000));
assert(!tt.reusable(reply,null,0,1,6000));
assert(tt.validKey('test_key_123456789'));
assert(!tt.validKey('bad key'));
const crypto = require('crypto');
const link = require('../runtime/link_crypto');
let saved = null, parked = true, receiver = null, streamStopped = false;
class FakeRelay {
    start(channel, since, cb) { assert(channel.startsWith('bmw_copilot_')); receiver = cb; }
    stop() { streamStopped = true; }
}
const pp = new pair.PhonePair(k => { saved=k; }, () => {}, () => parked, null, { link, RelayStream: FakeRelay });
assert(pp.open());
const first = pp.url;
const secret = Buffer.from(first.split('#k=')[1], 'hex');
function phoneMessage(obj) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secret, iv);
    const data = Buffer.concat([c.update(JSON.stringify(Object.assign({time:Date.now()},obj)), 'utf8'), c.final()]);
    return { time:Math.floor(Date.now()/1000), message:JSON.stringify({type:'copilot_encrypted',iv:iv.toString('hex'),tag:c.getAuthTag().toString('hex'),data:data.toString('hex')}) };
}
receiver({time:Math.floor(Date.now()/1000),message:JSON.stringify({mode:'custom_api',apiKey:'test_key_123456789'})});
assert.strictEqual(saved,null);
receiver(phoneMessage({mode:'gemini',apiKey:'test_key_123456789'}));
assert.strictEqual(saved,null);
receiver(phoneMessage({mode:'custom_api',apiKey:'test_key_123456789'}));
assert.strictEqual(saved,'test_key_123456789');
assert(!pp.active && !pp.url && streamStopped);
const old = receiver; saved=null;
assert(pp.open()); assert.notStrictEqual(pp.url,first);
old(phoneMessage({mode:'custom_api',apiKey:'test_key_123456789'})); assert.strictEqual(saved,null);
pp.close(); parked=false; assert(!pp.open()); assert(!pp.active);
console.log('PASS TomTom parser, freshness and phone pairing validation');

const spec = require('../../apps/speed_limit/app.json');
assert.strictEqual(spec.autostart, true);
assert(spec.screens[0].items.some(i => i[1] === 'SL_KEY_SAVE'));
['SL_TT_NET','SL_TT_COUNTS','SL_MAP_COVERAGE','SL_MAP_INSTALLED','SL_MAP_MATCH','SL_GPS_POS','SL_QR_SHOW'].forEach(id=>assert(spec.screens[0].items.some(i=>i[1]===id)));
assert(spec.screens.some(s=>s.name==='SL_QR'&&s.graphic==='SL_QR_GFX'));

const usbFs = require('fs'), usbOs = require('os');
const usbTmp = usbFs.mkdtempSync(path.join(usbOs.tmpdir(), 'sli-usb-'));
const usbDir = path.join(usbTmp, 'stick'), usbMounts = path.join(usbTmp, 'mounts'), usbFile = path.join(usbDir, 'tomtom-key.txt');
usbFs.mkdirSync(usbDir);
usbFs.writeFileSync(usbMounts, '/dev/sda1 ' + usbDir + ' vfat rw 0 0\n');
assert.throws(() => tt.readUsbKey(usbMounts, usbTmp), /not found/);
usbFs.writeFileSync(usbFile, 'test_key_123456789\r\n');
assert.strictEqual(tt.readUsbKey(usbMounts, usbTmp), 'test_key_123456789');
usbFs.writeFileSync(usbFile, 'invalid key');
assert.throws(() => tt.readUsbKey(usbMounts, usbTmp), /Invalid USB key format/);
usbFs.unlinkSync(usbFile); usbFs.unlinkSync(usbMounts); usbFs.rmdirSync(usbDir); usbFs.rmdirSync(usbTmp);
assert(spec.screens[0].items.some(i => i[1] === 'SL_USB_IMPORT'));

parked=true;
assert(pp.open(true));
assert(/^[0-9a-f]{32}$/.test(pp.code));
const codeSession=pair.sessionFromCode(pp.code);
assert.strictEqual(pp.url,pair.PAGE+'?channel='+codeSession.channel+'#k='+codeSession.secret);
assert.strictEqual(codeSession.secret.length,64);
assert.notStrictEqual(codeSession.channel.slice(12),codeSession.secret.slice(0,24));
const previousCode=pp.code;
pp.close();
assert.strictEqual(pp.code,'');
assert(pp.open(true));
assert.notStrictEqual(pp.code,previousCode);
pp.close();
assert.throws(()=>pair.sessionFromCode('bad'));
assert(spec.screens[0].items.some(i=>i[1]==='SL_TT_TEXT_PAIR'));
console.log('PASS QR-free pairing session');

parked=true;
assert(pp.open(true));
const rows = pair.pairingLinkRows(pp.url);
assert(rows.length <= 5 && rows.every(row => row.length <= 36));
assert.strictEqual(rows.join(''), pp.url);
assert.strictEqual(new (require('url').URL)(rows.join('')).hash, '#k=' + pair.sessionFromCode(pp.code).secret);
pp.close();
assert.deepStrictEqual(pair.pairingLinkRows(pp.url), []);
assert(spec.screens[0].items.some(i => i[1] === 'SL_TT_LINK'));
for (let i=1;i<=5;i++) assert(spec.screens[0].items.some(row => row[1] === 'SL_TT_LINK_'+i));
console.log('PASS direct phone pairing link');

const {limitOf}=require('../../apps/speed_limit/matcher');
const special = {limF:120,limB:90,src:SRC.VAR|(SRC.NUM<<2),conditionalF:{limit:100,plate:'WET'},flags:0};
assert.strictEqual(limitOf(special,1,{explicitOnly:true}).limit,120);
assert.deepStrictEqual(limitOf(special,1,{explicitOnly:true}).conditional,special.conditionalF);
assert.strictEqual(limitOf(special,-1,{explicitOnly:true}).conditional,null);
assert.strictEqual(limitOf(special,0,{explicitOnly:true}).limit,null);
assert.strictEqual(limitOf({limF:0,limB:0,src:SRC.VAR,unlimitedF:true,flags:1},0,{explicitOnly:true}).unlimited,true);
assert.strictEqual(limitOf({limF:0,limB:0,src:SRC.NONE,flags:0},1,{explicitOnly:true}).unlimited,false);
console.log('PASS special limits and directional conditions');

const { setupPairScreen, pairPng } = require('../../apps/speed_limit/pair_screen');
const { Canvas } = require('../runtime/canvas');
const qrSpec = spec.screens.find(s => s.name === 'SL_PAIR');
assert.strictEqual(qrSpec.kind, 'menu');
assert(qrSpec.items.some(i => i[0] === 'graphic' && i[1] === 'SL_PAIR_GFX'));
const qrRoot = usbFs.mkdtempSync(path.join(usbOs.tmpdir(), 'sli-qr-'));
const imageUrl = pair.PAGE + '?channel=bmw_copilot_' + 'a'.repeat(24) + '#k=' + 'b'.repeat(64);
const png = pairPng(imageUrl, Canvas);
assert.strictEqual(png.slice(0,8).toString('hex'), '89504e470d0a1a0a');
assert(png.readUInt32BE(16) <= 400 && png.readUInt32BE(16) === png.readUInt32BE(20));
if (process.env.SL_QR_TEST_PNG) usbFs.writeFileSync(process.env.SL_QR_TEST_PNG, png);
(async () => {
    let vis, calls = [], clicks = {}, files = [], nowParked = true;
    const mockPair = { active: true, url: imageUrl, status: 'Scan', parked: () => nowParked,
        close() { this.active = false; this.url = ''; this.status = 'Closed'; },
        open() { this.active = true; this.url = imageUrl; this.status = 'Scan'; return true; } };
    const rb = { createResourceHandles: ([f]) => { assert(usbFs.existsSync(f)); files.push(f); calls.push('create'); },
        destroyResourceHandles: ([f]) => { assert(files.indexOf(f) >= 0); calls.push('destroy'); } };
    const ui = { rhmi: { getResourceBundle: () => rb, flush: () => calls.push('flush') },
        comp: () => ({ setValue: (row, cell, file, kind) => {
            assert.strictEqual(row, 0); assert.strictEqual(cell, 'Graphic'); assert.strictEqual(kind, 'ResourceId');
            assert(usbFs.existsSync(file)); assert.strictEqual(usbFs.statSync(file).mode & 0o777, 0o644); calls.push('graphic');
        } }), text: () => {}, visible: () => {}, close: () => {}, onVisible: fn => { vis = fn; },
        onClick: (name, fn) => { clicks[name] = fn; } };
    const screen = setupPairScreen({ ui, log: { warn: () => { calls.push('warn'); } } }, { pair: mockPair }, { Canvas, root: qrRoot });
    try {
        vis('SL_PAIR', true);
        await screen.refresh();
        assert.deepStrictEqual(calls, ['create', 'graphic', 'flush']);
        await screen.refresh();
        assert.strictEqual(files.length, 1);
        nowParked = false;
        await screen.refresh();
        assert(!mockPair.active && !usbFs.existsSync(files[0]));
        vis('SL_PAIR', false);
        await screen.refresh();
        assert.deepStrictEqual(usbFs.readdirSync(qrRoot), []);
        assert(!calls.includes('warn'));
        console.log('PASS native QR resource, parked gate and cleanup');
    } finally { screen.stop(); await screen.refresh(); usbFs.rmdirSync(qrRoot); }
})().catch(err => { console.error(err); process.exitCode = 1; });
