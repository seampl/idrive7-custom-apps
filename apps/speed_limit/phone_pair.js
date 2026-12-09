'use strict';
const http=require('http');
const crypto=require('crypto');
const net=require('net');
const querystring=require('querystring');
const {validKey}=require('./tomtom');

function privateIp(ip) {
    return net.isIP(ip)===4 && (/^10\./.test(ip)||/^192\.168\./.test(ip)||/^172\.(1[6-9]|2\d|3[01])\./.test(ip));
}
class PhonePair {
    constructor(save, changed, parked) {this.save=save;this.changed=changed;this.parked=parked;this.server=null;this.timer=null;this.status='Closed';this.sockets=[];}
    close(status) {
        const s=this.server;this.server=null;clearTimeout(this.timer);this.timer=null;
        if(s){try{s.close();}catch(e){}}
        this.sockets.forEach(x=>x.destroy());this.sockets=[];
        this.status=status||'Closed';this.changed();
    }
    open(ip) {
        this.close();
        if(!this.parked()){this.status='Stop car first';this.changed();return;}
        if(!privateIp(ip)){this.status='Connect private phone hotspot';this.changed();return;}
        const code=crypto.randomBytes(6).toString('hex');
        let failures=0;
        const server=http.createServer((req,res)=>{
            const send=(status,html)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Connection':'close'});res.end(html);};
            if(this.server!==server || !this.parked() || req.headers.host!==ip+':8471' || req.url!=='/'){send(403,'Unavailable');return;}
            if(req.method==='GET'){
                send(200,'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><h1>Speed Limit - TomTom</h1><p>Use your private hotspot only. Enter the pairing code shown in the car.</p><form method="post"><p><label>Pairing code <input name="code" required autocomplete="off"></label></p><p><label>API key <input type="password" name="key" required autocomplete="off"></label></p><button>Save API key</button></form>');return;
            }
            if(req.method!=='POST' || !/^application\/x-www-form-urlencoded(?:;|$)/.test(req.headers['content-type']||'')){send(405,'Unsupported request');return;}
            let body='',size=0;
            req.on('error',()=>{});
            req.on('data',buf=>{size+=buf.length;if(size>1024){req.destroy();return;}body+=buf.toString('utf8');});
            req.on('end',()=>{
                if(this.server!==server || !this.parked()){send(403,'Unavailable');return;}
                const f=querystring.parse(body), key=typeof f.key==='string'?f.key.trim():'';
                if(f.code!==code || !validKey(key)){
                    failures++;send(403,'Invalid pairing code or key. Go back and try again.');
                    if(failures>=5)res.on('finish',()=>this.close('Too many attempts'));
                    return;
                }
                try{this.save(key);}catch(e){send(500,'Could not save key');return;}
                res.on('finish',()=>this.close('Key saved'));
                send(200,'<h1>API key saved</h1><p>Return to the car.</p>');
            });
        });
        this.server=server;
        server.on('connection',s=>{this.sockets.push(s);s.setTimeout(5000,()=>s.destroy());s.on('close',()=>{this.sockets=this.sockets.filter(x=>x!==s);});});
        server.on('error',()=>{if(this.server===server)this.close('Cannot open phone port');});
        server.listen(8471,ip,()=>{if(this.server!==server)return;this.status='http://'+ip+':8471';this.code=code;this.changed();});
        this.status='Opening phone access';this.code=null;this.changed();
        this.timer=setTimeout(()=>{if(this.server===server)this.close('Pairing expired');},120000);
    }
}
module.exports={PhonePair,privateIp};
