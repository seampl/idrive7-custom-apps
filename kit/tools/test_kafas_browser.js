'use strict';
const assert=require('assert'),fs=require('fs'),vm=require('vm'),crypto=require('crypto');
const {seal}=require('../../apps/kafas_explorer/export');
const raw=Buffer.from('{"type":"session","format":"kafas-jsonl-1"}\n');
const key=crypto.randomBytes(32),wire=seal(require('zlib').gzipSync(raw),key,crypto.randomBytes(12));
const elements={};
for(const id of ['status','fetch','download','fallback','raw','local'])elements[id]={style:{},hidden:true,disabled:true};
let downloads=[],requests=0,replaced=null;
const URLMock={createObjectURL:blob=>{downloads.push(blob);return 'blob:fixture';},revokeObjectURL:()=>{}};
const context={document:{getElementById:id=>elements[id]},location:{hash:'#id=Fixture.bin&k='+key.toString('hex'),pathname:'/idrive7-custom-apps/kafas.html'},history:{replaceState:(state,title,p)=>{replaced=p;}},URLSearchParams,URL:URLMock,Blob,Uint8Array,Response,DecompressionStream,crypto:crypto.webcrypto,
fetch:async(url,opts)=>{requests++;assert.strictEqual(url,'https://ntfy.sh/file/Fixture.bin');assert.strictEqual(opts.credentials,'omit');return {ok:true,arrayBuffer:async()=>wire.buffer.slice(wire.byteOffset,wire.byteOffset+wire.byteLength)};}};
const html=fs.readFileSync(require('path').join(__dirname,'../../docs/kafas.html'),'utf8');
vm.runInNewContext(html.match(/<script>([\s\S]*)<\/script>/)[1],context);
(async()=>{assert.strictEqual(requests,0);assert.strictEqual(replaced,'/idrive7-custom-apps/kafas.html');assert.strictEqual(elements.fetch.disabled,false);await elements.fetch.onclick();assert.strictEqual(requests,1);assert.strictEqual(elements.download.href,'blob:fixture');assert(elements.download.download.endsWith('.jsonl'));assert.strictEqual(await downloads[0].text(),raw.toString());console.log('PASS browser decryption and JSONL download');})().catch(e=>{console.error(e);process.exitCode=1;});
