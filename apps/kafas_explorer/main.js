'use strict';
const fs = require('fs');
const mgu = require('./kit/mgu');
const { scan } = require('./catalog');
const { Recorder } = require('./recorder');
const { upload, copyUsb } = require('./export');
const { screen } = require('./export_screen');
const VEHICLE='de.bmw.infotainment.vehicle.Vehicle2', SPEED='statusCarSpeed2';
const CONDITION='de.bmw.infrastructure.VehicleCondition', STATE='VehicleCondition';
const DATA = {
    'de.bmw.dass.GapVehicleAhead': ['GapVehicleDrivingAhead','DataFrontVehicle'],
    'de.bmw.infotainment.displaydataserver.DisplayDataServer': ['functionalLibraryData']
};
const conditionNumber = v => typeof v === 'number' ? v : ({ PARKEN_BN_NIO:1, PARKEN_BN_IO:2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG:3, WOHNEN:5, PRUEFEN_ANALYSE_DIAGNOSE:7, FAHRBEREITSCHAFT_HERSTELLEN:8, FAHREN:10, FAHRBEREITSCHAFT_BEENDEN:12 })[v];
mgu.run({
    async start(ctx) {
        const { ui, log, app, signals } = ctx;
        const rec = new Recorder(ctx.dataDir);
        let catalog=null, speed=null, speedAt=0, condition=null, status=fs.existsSync(rec.file)?'Last recording available':'Ready', mainVisible=false, busy=false, cancelUpload=null;
        let generation=0, subscriptions=[], gates=[], stopped=false, lastSpeed=null,lastState=null, capturing=false;
        const parked=()=> !stopped && speed!==null && speed<=1 && (Date.now()-speedAt<=15000 || condition===5 || condition===7 || (condition>=1&&condition<=3));
        const qr=screen(ctx,parked);
        const shown={};
        const render=()=>{
            if(!mainVisible)return;
            const rows={KFX_STATUS:rec.active?'Recording - keep this app open for first test':status,KFX_COUNT:'Samples: '+rec.count+' | skipped: '+rec.skipped,KFX_CANDIDATES:catalog?'Catalog: '+catalog.matches.length+' matches / '+catalog.inventory.length+' fields':'Catalog: not scanned'};
            Object.keys(rows).forEach(k=>{if(shown[k]!==rows[k]){shown[k]=rows[k];ui.text(k,rows[k]);}});
            const enabled={KFX_SCAN:parked()&&!rec.active&&!busy,KFX_START:parked()&&!rec.active&&!busy,KFX_STOP:rec.active,KFX_EXPORT:parked()&&!rec.active&&!busy&&fs.existsSync(rec.file),KFX_USB:parked()&&!rec.active&&!busy&&fs.existsSync(rec.file)};
            Object.keys(enabled).forEach(k=>{const key=k+':enabled';if(shown[key]!==enabled[k]){shown[key]=enabled[k];ui.enabled(k,enabled[k]);}});
        };
        const release=()=>{capturing=false;generation++;const old=subscriptions;subscriptions=[];old.forEach(s=>Promise.resolve(s.shutdown()).catch(()=>{}));};
        const end=reason=>{if(rec.active)rec.stop(reason);release();status='Stopped: '+reason;render();};
        const readCatalog=()=>{try{catalog=scan();status='Catalog scanned';return true;}catch(e){status='Catalog unavailable';return false;}};
        const guard=()=>{if(!parked()){status='Stop the car first (live speed required)';render();return false;}return true;};
        const watch=async (iface,handlers,gen,gate)=>{
            try {
                const sub=await signals.watch(iface,'1',handlers,log,iface===VEHICLE?{pollMs:2000}:undefined);
                if(stopped||(!gate&&(gen!==generation||!rec.active))){await sub.shutdown();return;}
                (gate?gates:subscriptions).push(sub);
                if(!gate)rec.meta('subscription',{iface,available:!!sub.available,error:sub.error?'Unavailable':null});
            }catch(e){if(!gate&&gen===generation)rec.meta('subscription',{iface,available:false,error:'Unavailable'});}
        };
        const start=()=>{
            if(!guard()||busy||rec.active)return;
            if(!catalog)readCatalog();
            try {
                const requested=Object.keys(DATA).map(iface=>({iface,fields:DATA[iface]}));
                rec.start(catalog,requested);
                if(lastSpeed!==null)rec.event(VEHICLE,SPEED,lastSpeed,true);
                if(lastState!==null)rec.event(CONDITION,STATE,lastState,true);
                capturing=true;
                const gen=++generation;
                Object.keys(DATA).forEach(iface=>{
                    const handlers={};
                    DATA[iface].forEach(field=>{handlers[field]=v=>{if(gen===generation&&rec.active)rec.event(iface,field,v);};});
                    watch(iface,handlers,gen,false);
                });
                status='Recording';
            }catch(e){status='Cannot start recording';}
            render();
        };
        const speedHandler=v=>{
            lastSpeed=v;
            const raw=v&&v.speedVehicleCentreOfGravity;
            speed=typeof raw==='number'&&isFinite(raw)&&raw>=0&&raw<65535?raw/64:null;
            speedAt=Date.now();
            rec.event(VEHICLE,SPEED,v);
            if(!parked()){if(cancelUpload)cancelUpload();qr.moving();}
        };
        const conditionHandler=v=>{
            lastState=v; condition=conditionNumber(v&&v.statusConditionVehicle);
            rec.event(CONDITION,STATE,v);
            if(rec.active&&((condition>=1&&condition<=3)||condition===12))end('vehicle stopped');
            render();
        };
        watch(VEHICLE,{[SPEED]:speedHandler},0,true);
        watch(CONDITION,{[STATE]:conditionHandler},0,true);
        ui.onVisible((name,on)=>{if(name==='MAIN'){mainVisible=on;if(on){Object.keys(shown).forEach(k=>delete shown[k]);render();}}});
        ui.onClick('KFX_SCAN',()=>{if(guard()&&!rec.active&&!busy)readCatalog();render();});
        ui.onClick('KFX_START',start);
        ui.onClick('KFX_STOP',()=>{if(rec.active)end('manual stop');});
        ui.onClick('KFX_EXPORT',async()=>{
            if(!guard()||busy||rec.active||!fs.existsSync(rec.file))return;
            busy=true;status='Encrypting and uploading selected recording';render();
            try{
                const url=await upload(rec.file,require('./kit/tls_dates'),cancel=>{cancelUpload=cancel;},p=>{status='Uploading '+p.part+'/'+p.total+' ('+Math.ceil(p.bytes/1024)+' KiB)';render();});
                if(!parked())throw Error('Car not stationary');
                status='Encrypted export ready';
                await qr.show(url);
            }catch(e){const why=String(e&&e.message||'Unknown error').replace(/https?:\\/\\/[^ ]+/g,'[url]').slice(0,100);status='Export: '+why;log.warn('KAFAS export: '+why);}
            finally{cancelUpload=null;busy=false;render();}
        });
        ui.onClick('KFX_USB',()=>{if(!guard()||busy||rec.active||!fs.existsSync(rec.file))return;try{status=copyUsb(rec.file)?'Copied JSONL to USB':'No writable USB found';}catch(e){status='USB export failed';}render();});
        const timer=setInterval(()=>{
            rec.tick();if(capturing&&!rec.active){release();status='Stopped: '+rec.reason;}
            if(!parked()){if(cancelUpload)cancelUpload();qr.moving();}
            render();
        },1000);
        app.on('shutdown',()=>{stopped=true;clearInterval(timer);if(rec.active)rec.stop('app shutdown');release();gates.forEach(s=>Promise.resolve(s.shutdown()).catch(()=>{}));if(cancelUpload)cancelUpload();qr.close();});
        render();
    }
});
