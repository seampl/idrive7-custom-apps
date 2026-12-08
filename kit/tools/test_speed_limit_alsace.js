'use strict';
const assert = require('assert');
const { limitOf } = require('../../apps/speed_limit/matcher');
const { SRC } = require('../../apps/speed_limit/limitpack');
const d = { explicitOnly: true };
const p = (f,b,sf,sb) => ({limF:f,limB:b,src:sf|(sb<<2),cls:0,flags:0});
assert.strictEqual(limitOf(p(50,50,SRC.NUM,SRC.NUM),1,d).limit,50);
assert.strictEqual(limitOf(p(50,70,SRC.NUM,SRC.NUM),-1,d).limit,70);
assert.strictEqual(limitOf(p(50,70,SRC.NUM,SRC.NUM),0,d).limit,null);
assert.strictEqual(limitOf(p(60,60,SRC.ZONE,SRC.ZONE),1,d).limit,null);
assert.strictEqual(limitOf(p(0,0,SRC.NONE,SRC.NONE),1,d).limit,null);
assert.strictEqual(limitOf(p(0,0,SRC.VAR,SRC.VAR),1,d).limit,null);
if(process.argv[2]) {
    const {LimitPack}=require('../../apps/speed_limit/limitpack');
    const pack=LimitPack.open(process.argv[2]);
    assert.strictEqual(pack.meta.region,'Alsace (explicit limits only)');
    assert(pack.count>0);
    let known=0;
    for(let i=0;i<pack.count;i++){const q=pack.piece(i);if(limitOf(q,1,d).limit!==null)known++;}
    assert(known>0);
    pack.close();
    console.log('explicit roads:',known);
}
console.log('PASS explicit limit checks');
