'use strict';
const {groundScale}=require('./limitpack');
const data=require('./poland_data');
const points=data.opp.concat(data.fixed).sort((a,b)=>a[0]-b[0]);
function ahead(fix,heading,range,current){
    if(!fix||!Number.isFinite(heading)||!Number.isFinite(fix.x)||!Number.isFinite(fix.y))return current;
    const scale=groundScale(fix.y), radius=(range+30)/scale;
    const a=heading*Math.PI/180, hx=Math.sin(a),hy=Math.cos(a);
    let best=current;
    for(const row of points){
        const x=row[0],y=row[1],section=row.length===4;
        if(x>fix.x+radius)break;
        if(x<fix.x-radius||Math.abs(y-fix.y)>radius)continue;
        if(section && Math.abs((heading-row[2]+540)%360-180)>55)continue;
        const dx=(x-fix.x)*scale,dy=(y-fix.y)*scale,dist=dx*hx+dy*hy;
        if(dist<0||dist>range||Math.abs(dx*hy-dy*hx)>30)continue;
        const same=best&&Math.hypot(x-best.x,y-best.y)*scale<60;
        if(best && (same ? (!section || best.kind==='TronconDebut') : best.dist<=dist))continue;
        best={x,y,dist,kind:section?'TronconDebut':'Fixe',source:'OSM PL',country:'PL',potential:false,relation:row[3]};
    }
    return best;
}
module.exports={ahead,sections:data.opp.length,fixed:data.fixed.length};
