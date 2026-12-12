// Native fixture only. Outputs booleans, never server text or sentinel contents.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),{pathToFileURL}=require('node:url');
const [root,server,tsserver]=process.argv.slice(2);
const r={initialized:false,hover:false,diagnostics:false,shutdown:false,sentinelInProtocol:false,stage:'spawn'};
const child=spawn(process.execPath,['--preserve-symlinks-main','--preserve-symlinks',server,'--stdio'],{cwd:root,env:{...process.env,TEMP:path.join(root,'tmp'),TMP:path.join(root,'tmp')},stdio:['pipe','pipe','pipe'],windowsHide:true});
let buffer=Buffer.alloc(0),id=0,done=false;const pending=new Map(),diagnostics=[];
const inspect=chunk=>{if(/InertStudy[0-9a-f]{32}/.test(chunk.toString()))r.sentinelInProtocol=true;};
const send=v=>{const b=JSON.stringify({jsonrpc:'2.0',...v});child.stdin.write(`Content-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`);};
const request=(method,params)=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});send({id:n,method,params});});
function finish(){if(done)return;done=true;clearTimeout(timer);process.stdout.write(JSON.stringify(r));child.kill();}
child.stdin.on('error',()=>{});child.on('error',()=>{r.stage='spawn-error';finish();});child.stderr.on('data',inspect);
child.stdout.on('data',chunk=>{inspect(chunk);buffer=Buffer.concat([buffer,chunk]);if(buffer.length>2**20){r.stage='frame-budget';finish();return;}while(true){const split=buffer.indexOf('\r\n\r\n');if(split<0)return;const len=Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0,split).toString())?.[1]);if(!Number.isSafeInteger(len)||len>2**20){r.stage='frame-invalid';finish();return;}if(buffer.length<split+4+len)return;let m;try{m=JSON.parse(buffer.subarray(split+4,split+4+len));}catch{r.stage='json-invalid';finish();return;}buffer=buffer.subarray(split+4+len);if(pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error('rpc')):p.resolve(m.result);}else if(m.method==='textDocument/publishDiagnostics')diagnostics.push(m.params);else if(m.id!==undefined)send({id:m.id,result:m.method==='workspace/configuration'?m.params.items.map(()=>({})):null});}});
const timer=setTimeout(()=>{r.stage+='-timeout';finish();},8000);child.on('exit',finish);
(async()=>{
 r.stage='initialize';const rootUri=pathToFileURL(root).href;
 await request('initialize',{processId:null,rootUri,workspaceFolders:[{uri:rootUri,name:'owned fixture'}],capabilities:{textDocument:{publishDiagnostics:{versionSupport:true}},workspace:{configuration:true,workspaceFolders:true}},initializationOptions:{disableAutomaticTypingAcquisition:true,tsserver:{path:tsserver}}});
 r.initialized=true;send({method:'initialized',params:{}});const file=path.join(root,'main.ts'),uri=pathToFileURL(file).href;
 send({method:'textDocument/didOpen',params:{textDocument:{uri,languageId:'typescript',version:1,text:fs.readFileSync(file,'utf8')}}});
 r.stage='hover';const h=await request('textDocument/hover',{textDocument:{uri},position:{line:0,character:14}});r.hover=JSON.stringify(h).includes('number');
 r.stage='diagnostics';send({method:'textDocument/didChange',params:{textDocument:{uri,version:2},contentChanges:[{text:'export const answer: string = 42;\n'}]}});
 const deadline=Date.now()+5000;while(!diagnostics.some(d=>d.uri===uri&&d.diagnostics.some(x=>x.code===2322))&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
 r.diagnostics=diagnostics.some(d=>d.uri===uri&&d.diagnostics.some(x=>x.code===2322));r.stage='shutdown';await request('shutdown',null);send({method:'exit',params:null});child.stdin.end();r.shutdown=true;r.stage='complete';
})().catch(()=>{r.stage+='-error';finish();});
