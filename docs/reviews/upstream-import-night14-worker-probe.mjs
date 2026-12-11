// Defensive loopback-only diagnostic, not a passing WebSocket isolation test.
import { createRequire } from 'node:module';
import { join } from 'node:path';
const require = createRequire(join(process.cwd(), 'package.json'));
const { build } = require('esbuild');
const { chromium } = require('playwright-core');
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
const bundle = await build({ entryPoints:['src/tools/browser/browser-request-guard.ts'], bundle:true, write:false, platform:'node', format:'esm' });
const {BrowserRequestGuard} = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const results=[];
for(let repetition=1;repetition<=20;repetition++) {
 let connections=0,bytes=0,upgrades=0,requests=0;
 const spy=createServer((_q,r)=>{requests++;r.end('ordinary')});spy.on('connection',s=>{connections++;s.on('data',data=>bytes+=data.length)});spy.on('upgrade',(_q,s)=>{upgrades++;s.destroy()});
 await new Promise(resolve=>spy.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({executablePath:process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH,headless:true,chromiumSandbox:process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX!=='1',args:['--no-proxy-server']});
 try {
  const context=await browser.newContext(),page=await context.newPage(),guard=new BrowserRequestGuard(p=>p===page);
  guard.update({policy:{blockedDomains:['localhost'],allowedDomains:[]},reader:{sessionId:'worker-diagnostic',workingDir:process.cwd()}});await guard.bind(page);
  const ordinary=await page.evaluate(url=>new Promise(resolve=>{const worker=new Worker(URL.createObjectURL(new Blob([`postMessage('ordinary');new WebSocket(${JSON.stringify(url)});`],{type:'application/javascript'})));worker.onmessage=e=>resolve(e.data)}),`ws://localhost:${spy.address().port}/socket`);
  await page.waitForTimeout(300);if(ordinary!=='ordinary')throw Error('Ordinary worker failed');
  await browser.close();results.push({repetition,proof:'executed',ordinary,connections,requests,bytes,upgrades});
 } finally {await browser.close();spy.closeAllConnections();await new Promise(resolve=>spy.close(resolve))}
}
const output=process.argv[2];if(output)writeFileSync(output,JSON.stringify(results,null,2));
console.log(JSON.stringify({proof:'executed',repetitions:results.length,connections:results.reduce((n,r)=>n+r.connections,0),requests:results.reduce((n,r)=>n+r.requests,0),bytes:results.reduce((n,r)=>n+r.bytes,0),upgrades:results.reduce((n,r)=>n+r.upgrades,0)}));
