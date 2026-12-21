'use strict';
const assert=require('assert'),path=require('path'),fs=require('fs');
const dir=path.resolve(process.argv[2]||'apps/speed_limit');
const {RegionalPack}=require(dir+'/regional_pack'),{Matcher}=require(dir+'/matcher'),{groundScale,merc,unmerc}=require(dir+'/limitpack'),pl=require(dir+'/poland_cameras'),data=require(dir+'/poland_data'),{voiceFor}=require(dir+'/camera_voice');
const p=new RegionalPack(dir), probe=new Set();
let hits=0,reverse=0,road=0;
for(const [x,y,h,id] of data.opp) {
 const a=h*Math.PI/180,r=100/groundScale(y);
 const pos={x:x-r*Math.sin(a),y:y-r*Math.cos(a)};
 const event=pl.ahead(pos,h,600,null);
 if(event&&event.relation===id){hits++;assert.strictEqual(voiceFor(event),'average_speed');}
 else console.log('Other nearby camera',id,event);
 const opp=pl.ahead({x:x+r*Math.sin(a),y:y+r*Math.cos(a)},(h+180)%360,600,null);
 if(opp&&opp.relation===id)reverse++;
 const matcher=new Matcher(p,{defaults:{explicitOnly:true}});
 const rec=matcher.update({x,y,speed:80,heading:h},1000);
 if(rec.limit)road++;
 if([19888425,19888426,21071489,21071490,20407289,20407290,17239467,20227779].includes(id))console.log('OPP',id,'road',rec.state,rec.limit,'alert',event.kind,Math.round(event.dist));
}
console.log('OPP entry / reverse false positives / map at entry',hits,reverse,road);
assert(!reverse);assert.strictEqual(hits,data.opp.length);assert.strictEqual(hits,230);
assert(!pl.ahead(null,null,600,null));
let tests=0;
for(const [key] of p.pl.index){
 const rows=p.pl.tile(key);
 for(const q of rows){
   probe.add(q.way);assert.strictEqual(p.regionOf(q.id),'Polska');
   assert.strictEqual(p.piece(q.id).way,q.way);
   if(tests++%1000===0){
    const x=q.pts[0],y=q.pts[1];
    assert(p.regionsAt(x,y).includes('Polska'));
    assert(p.near(x,y,55).some(id=>p.piece(id).way===q.way));
   }
 }
}
console.log('PL tiles, distinct ways, rows including tile overlap:',p.pl.index.size,probe.size,tests);
assert.strictEqual(probe.size,p.pl.meta.stats.ways);
p.close();
for(const [lat,lon] of [[51.11,17.04],[52.4,16.9],[53.43,14.55],[54.35,18.65],[54.18,15.58],[53.91,14.25],[50.06,19.94],[52.23,21.01],[49.3,19.95]]){
 const [x,y]=merc(lat,lon);assert(p.covers(x,y,2000));assert(p.near(x,y,2000).length>0);
}
p.close();console.log('PASS PL');
