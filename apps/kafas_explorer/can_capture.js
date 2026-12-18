'use strict';

const fs = require('fs');
const { spawn } = require('child_process');
const SYS = '/sys/class/net';
const TOOLS = ['/usr/bin/candump','/bin/candump','/usr/sbin/candump','/sbin/candump','/usr/local/bin/candump'];
const FILTER = '287:C00007FF';
const MAX_INTERFACES = 4;
const MAX_CAPTURED = 30000;
const MAX_RECORDED = 1500;
const PERIOD_MS = 200;

function nameOK(name) {return typeof name==='string'&&/^[A-Za-z0-9_.-]{1,15}$/.test(name)&&name!=='.'&&name!=='..';}

function inventory(io) {
    io=io||fs;
    const interfaces=[];
    let error=null;
    try {
        io.readdirSync(SYS).filter(nameOK).sort().slice(0,128).forEach(name=>{
            let type=null,state=null;
            try{const val=String(io.readFileSync(SYS+'/'+name+'/type','utf8')).trim();if(/^\d+$/.test(val))type=Number(val);}catch(e){}
            try{const val=String(io.readFileSync(SYS+'/'+name+'/operstate','utf8')).trim();if(/^[a-z_]{1,20}$/.test(val))state=val;}catch(e){}
            interfaces.push({name,type,state});
        });
    }catch(e){error=String(e&&e.code||'unavailable').slice(0,40);}
    const tool=TOOLS.find(p=>{try{io.accessSync(p,fs.constants.X_OK);return true;}catch(e){return false;}})||null;
    const can=interfaces.filter(x=>x.type===280&&x.state!=='down').slice(0,MAX_INTERFACES).map(x=>x.name);
    return {interfaces,can,tool,error};
}

function parseLine(line,allowed) {
    const m=/^\s*\((\d{1,12}\.\d{1,9})\)\s+([A-Za-z0-9_.-]{1,15})\s+287(#(?:[A-Fa-f0-9]{2}){0,8}|##[A-Fa-f0-9](?:[A-Fa-f0-9]{2}){0,64})\s*$/.exec(line);
    if(!m||!allowed.includes(m[2]))return null;
    const fd=m[3].startsWith('##'), data=m[3].slice(fd?3:1).toUpperCase();
    return {iface:m[2],timestamp:m[1],id:'287',data,fd,fdFlags:fd?m[3][2].toUpperCase():null};
}

function startCanCapture(rec,opts) {
    opts=opts||{};
    const inv=(opts.inventory||inventory)();
    rec.meta('can_inventory',inv);
    const candidates=inv.can.filter(nameOK).slice(0,MAX_INTERFACES);
    if(!inv.tool||!TOOLS.includes(inv.tool)||!candidates.length) {
        rec.meta('can_status',{state:!candidates.length?'no_socketcan_interface':'candump_unavailable'});
        return {stop(){}};
    }
    const now=opts.now||Date.now;
    const live=opts.live||(()=>rec.active);
    const launch=opts.spawn||spawn;
    const last=Object.create(null);
    let child,ended=false,buffer='',stderr='',seen=0,written=0,skipped=0;
    const finish=(reason,extra)=>{
        if(ended)return;
        ended=true;
        rec.meta('can_summary',Object.assign({reason,seen,written,skipped},extra||{}));
        if(child&&reason!=='process_exit'){try{child.kill('SIGTERM');}catch(e){}}
    };
    try {
        if(!live())return {stop(){}};
        child=launch(inv.tool,['-L','-n',String(MAX_CAPTURED)].concat(candidates.map(name=>name+','+FILTER)),{shell:false,stdio:['ignore','pipe','pipe']});
        rec.meta('can_status',{state:'capture_started',interfaces:candidates,id:'287',periodMs:PERIOD_MS,maxRecorded:MAX_RECORDED});
        child.on('error',e=>finish('process_error',{error:String(e&&e.code||e&&e.message||e).slice(0,100)}));
        child.on('close',(code,signal)=>finish('process_exit',{code,signal,stderr}));
        if(child.stderr)child.stderr.on('data',data=>{if(stderr.length<120)stderr=(stderr+String(data)).slice(0,120);});
        if(child.stdout)child.stdout.on('data',chunk=>{
            if(ended)return;
            if(!live()){finish('recording_stopped');return;}
            buffer+=String(chunk);
            let newline;
            while((newline=buffer.indexOf('\n'))>=0&&!ended) {
                const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);
                const frame=parseLine(line,candidates);
                if(!frame)continue;
                seen++;
                const t=now();
                if(last[frame.iface]!==undefined&&t-last[frame.iface]>=0&&t-last[frame.iface]<PERIOD_MS){skipped++;continue;}
                if(!live()){finish('recording_stopped');break;}
                last[frame.iface]=t;
                rec.event('socketcan','0x287', {timestamp:frame.timestamp,data:frame.data,fd:frame.fd,fdFlags:frame.fdFlags},true,frame.iface,'candump');
                written++;
                if(written>=MAX_RECORDED)finish('sample_limit');
            }
            if(buffer.length>2048)buffer='';
        });
    }catch(e){finish('process_error',{error:String(e&&e.code||e&&e.message||e).slice(0,100)});}
    return {stop(){finish('manual_stop');}};
}

module.exports={inventory,parseLine,startCanCapture,FILTER,PERIOD_MS,MAX_CAPTURED,MAX_RECORDED};
