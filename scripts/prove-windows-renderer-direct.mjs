import {createServer} from 'node:http';
import {mkdtemp,mkdir,copyFile,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
if(process.platform!=='win32'||process.env.ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER!=='1')throw Error('Set ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1 on Windows');
const [evidence,chrome]=process.argv.slice(2);if(!evidence||!chrome)throw Error('Arguments: fresh evidence JSON, installed chrome.exe');
try{await readFile(evidence);throw Error('Evidence exists');}catch(e){if(e.code!=='ENOENT')throw e;}
const scripts=fileURLToPath(new URL('.',import.meta.url));let tcp=0,http=0;const rows=[];
const server=createServer((req,res)=>{http++;res.writeHead(200,{'Content-Type':'text/plain','Access-Control-Allow-Origin':'*'});res.end('ordinary spy response');});server.on('connection',()=>tcp++);
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;
try {for(let iteration=1;iteration<=20;iteration++)for(const mode of ['baseline','appcontainer']){
 const root=await mkdtemp(join(tmpdir(),'Atomic renderer città '));await mkdir(join(root,'out'));const before={tcp,http};
 try{
  const started=Date.now();const output=await new Promise((resolve,reject)=>{const p=spawn('pwsh',['-NoProfile','-File',join(scripts,'prove-windows-renderer-direct-round.ps1'),'-Root',root,'-Endpoint',`http://127.0.0.1:${port}/${iteration}/${mode}`,'-Chrome',chrome,'-Mode',mode],{windowsHide:true,stdio:['ignore','pipe','pipe']});let out='',err='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err+=b);p.on('error',reject);p.on('exit',code=>code===0?resolve(out):reject(Error('Round helper exit '+code+'; stderr bytes '+err.length)));});
  const native=JSON.parse(output.trim());rows.push({type:'executed',iteration,...native,jpeg:native.result?.jpeg===true,complete:native.result?.complete===true,tcp:tcp-before.tcp,http:http-before.http,elapsedMs:Date.now()-started});
  await writeFile(evidence,JSON.stringify({type:'executed',date:new Date().toISOString(),chrome,spy:'127.0.0.1',rows},null,2));
 }finally{if(!resolve(root).startsWith(resolve(tmpdir())+'\\'))throw Error('Cleanup outside temp');await rm(root,{recursive:true});}
}}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
