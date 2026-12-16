'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const qr = require('./qr');
function png(url, Canvas) {
    const q = qr.encode(Buffer.from(url,'utf8'),{ecl:'M'});
    const k = Math.max(1,Math.floor(400/(q.size+8))), side=(q.size+8)*k;
    const cv = new Canvas(side,side); cv.clear('#ffffff');
    for(let y=0;y<q.size;y++) for(let x=0;x<q.size;x++) if(q.get(x,y)) cv.fillRect((x+4)*k,(y+4)*k,k,k,'#000000');
    return cv.png();
}
function screen(ctx, parked) {
    const ui=ctx.ui, Canvas=require('./kit/canvas').Canvas;
    let url='', dir=null, file=null, shown='', visible=false, timer=null, chain=Promise.resolve();
    const retire=async()=> {
        if(file) {
            try { await ui.rhmi.getResourceBundle().destroyResourceHandles([file]); } catch(e) {}
            try { fs.unlinkSync(file); } catch(e) {}
            file=null; shown='';
        }
        if(dir) { try { fs.rmdirSync(dir); } catch(e) {} dir=null; }
    };
    const draw=async()=> {
        if(!visible || !url || !parked()) { await ui.visible('KFX_QR_GFX',false); await retire(); return; }
        if(shown===url) return;
        await retire();
        const root=fs.existsSync('/dev/shm')?'/dev/shm':os.tmpdir();
        dir=fs.mkdtempSync(path.join(root,'kafas_qr_')); fs.chmodSync(dir,0o755);
        const next=path.join(dir,crypto.randomBytes(12).toString('hex')+'.png');
        const rb=ui.rhmi.getResourceBundle();
        try {
            fs.writeFileSync(next,png(url,Canvas),{mode:0o644}); fs.chmodSync(next,0o644);
            file=next;
            await rb.createResourceHandles([next]);
            if(!visible || !url || !parked()) { await retire(); return; }
            await ui.comp('KFX_QR_GFX').setValue(0,'Graphic',next,'ResourceId');
            await ui.rhmi.flush();
            await ui.visible('KFX_QR_GFX',true);
            shown=url;
        } catch(e) { await retire(); throw e; }
    };
    const queue=()=> { chain=chain.then(draw).catch(()=>ctx.log.warn('KAFAS export QR failed')); return chain; };
    const close=()=> { url=''; visible=false; if(timer)clearTimeout(timer); timer=null; return queue(); };
    ui.onVisible((name,on)=>{ if(name!=='KFX_QR')return; visible=on; if(on)queue(); else close(); });
    ui.onClick('KFX_BACK',()=>{close();return ui.close('KFX_QR');});
    return {
        show(value) { url=value; if(timer)clearTimeout(timer); timer=setTimeout(()=>{close();ui.close('KFX_QR');},180000); return ui.open('KFX_QR'); },
        close,
        moving() { if(url && !parked()){close();ui.close('KFX_QR');} }
    };
}
module.exports={screen,png};
