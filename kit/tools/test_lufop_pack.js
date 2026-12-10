'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const {CameraPack,CameraHeading,chooseCamera,loadCameraPack,importUsb,NAME,KINDS}=require('../../apps/speed_limit/lufop_pack');
function fixture(rows){
    const meta=Buffer.from(JSON.stringify({source:'Lufop.net',license:'ODbL-1.0',recordCount:rows.length,kinds:KINDS,fileDates:['2026-10-30']}));
    const b=Buffer.alloc(12+meta.length+12*rows.length);b.write('LFC1');b.writeUInt32LE(rows.length,4);b.writeUInt32LE(meta.length,8);meta.copy(b,12);
    rows.forEach((r,i)=>{const o=12+meta.length+i*12;b.writeInt32LE(r[0]*10,o);b.writeInt32LE(r[1]*10,o+4);b[o+8]=r[2];b[o+9]=80;b.write('FR',o+10);});
    return b;
}
const bytes=fixture([[-100,100,0],[0,-100,0],[0,100,7],[0,300,0],[100,100,0]]);
const pack=new CameraPack(bytes),fix={x:0,y:0,heading:0};
assert.strictEqual(pack.fixed,4);assert.strictEqual(pack.ahead(fix,0,false).dist,300);
assert.strictEqual(pack.ahead(fix,0,true).kind,'Mobile');assert(pack.ahead(fix,0,true).potential);
assert.strictEqual(pack.ahead(fix,180,false).dist,100);
assert.strictEqual(pack.ahead({x:1000,y:0},0,true),null);
assert.strictEqual(pack.ahead(fix,null,true),null);
assert.throws(()=>new CameraPack(bytes.slice(0,-1)));
assert.throws(()=>new CameraPack(fixture([[10,0,0],[0,0,0]])));
assert.throws(()=>new CameraPack(fixture([[0,0,99]])));
const h=new CameraHeading();
assert.strictEqual(h.update(fix,30,1000),0);
assert.strictEqual(h.update(fix,0,2000),null);
assert.strictEqual(h.update({x:0,y:0},30,3000),null);
assert.strictEqual(h.update({x:10,y:0},30,4000),90);
assert.strictEqual(h.update({x:10,y:0},30,10000),null);
assert.strictEqual(chooseCamera({dist:120}, {dist:100,source:'Lufop'}).source,'OSM');
assert.strictEqual(chooseCamera({dist:250}, {dist:100,source:'Lufop'}).source,'Lufop');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'lufop-')),stick=path.join(tmp,'stick'),data=path.join(tmp,'data'),mount=path.join(tmp,'mounts');
fs.mkdirSync(stick);fs.mkdirSync(data);
fs.writeFileSync(mount,'/dev/sda1 '+stick+' vfat rw 0 0\n');
assert.throws(()=>importUsb(data,mount,tmp),/not found/);
fs.writeFileSync(path.join(stick,NAME),bytes);assert.strictEqual(importUsb(data,mount,tmp).count,5);
assert.strictEqual(loadCameraPack(data,tmp).location,'USB');
fs.writeFileSync(path.join(stick,NAME),Buffer.from('bad'));
assert.throws(()=>importUsb(data,mount,tmp));assert.strictEqual(CameraPack.open(path.join(data,NAME)).count,5);
fs.unlinkSync(path.join(stick,NAME));fs.unlinkSync(path.join(data,NAME));fs.unlinkSync(mount);fs.rmdirSync(stick);fs.rmdirSync(data);fs.rmdirSync(tmp);
const bundled=process.argv[2]||path.join(__dirname,'../../apps/speed_limit',NAME);
if(fs.existsSync(bundled)){const real=CameraPack.open(bundled);assert(real.count>0);console.log('Verified real Lufop records: '+real.count);}
console.log('PASS Lufop pack, search, heading, source selection and USB import');
