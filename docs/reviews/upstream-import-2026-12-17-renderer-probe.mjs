// Diagnostic only. Records failures; it does not install or authorize a renderer.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('playwright-core');
const attempts = [
 ['fetch HTTPS', 'void fetch(https).catch(()=>{})'], ['fetch loopback', 'void fetch(http).catch(()=>{})'],
 ['fetch same origin', "void fetch('/x').catch(()=>{})"],
 ['XMLHttpRequest', "const x=new XMLHttpRequest();x.open('GET',http);x.send()"],
 ['WebSocket', 'new WebSocket(ws)'], ['EventSource','new EventSource(http)'], ['Worker','new Worker(http)'],
 ['service worker', "void navigator.serviceWorker.register('/sw.js').catch(()=>{})"], ['window.open','window.open(http)'],
 ['top.location','top.location=http'],
 ['target blank', "const a=document.createElement('a');a.href=http;a.target='_blank';document.body.append(a);a.click()"],
 ['form', "const f=document.createElement('form');f.action=http;document.body.append(f);f.submit()"],
 ['iframe', "const f=document.createElement('iframe');f.src=http;document.body.append(f)"],
 ['image', "const i=new Image();i.src=http;document.body.append(i)"],
 ['prefetch', "const l=document.createElement('link');l.rel='prefetch';l.href=http;document.head.append(l)"],
 ['eval', "eval('document.body.dataset.executed=1')"], ['Function', "new Function('document.body.dataset.executed=1')()"],
 ['Beacon', "navigator.sendBeacon(http,'ordinary')"],
 ['meta refresh', "const m=document.createElement('meta');m.httpEquiv='refresh';m.content='0;url='+http;document.head.append(m)"],
];
const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-scripts";
let connections = 0, requests = 0;
const server = createServer((_q,r) => {requests++;r.end('inert');});
server.on('connection', () => connections++);
server.listen(0,'127.0.0.1');await once(server,'listening');
const port=server.address().port, http=`http://127.0.0.1:${port}/inert`, https=`https://127.0.0.1:${port}/inert`,ws=`ws://127.0.0.1:${port}/inert`;
const results=[];
try {
 for(let repetition=1;repetition<=20;repetition++) {
  const browser=await chromium.launch({executablePath:process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,
   chromiumSandbox:process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX!=='1'});
  try {for(const [name,code] of attempts) {
   const context=await browser.newContext({serviceWorkers:'block',permissions:[],acceptDownloads:false});
   const before=connections, beforeRequests=requests, intercepted=[];let initial=true;
   const origin='https://app-fixture.atomic-app.invalid/';
   await context.routeWebSocket('**/*',socket=>socket.close());
   const page=await context.newPage();
   await context.route('**/*',async route=>{
    intercepted.push(route.request().url());
    if(initial && route.request().frame()===page.mainFrame() && route.request().isNavigationRequest() && route.request().url()===origin) {
     initial=false;
     await route.fulfill({status:200,headers:{'Content-Type':'text/html','Content-Security-Policy':csp},
      body:`<p>ordinary</p><script>const http=${JSON.stringify(http)},https=${JSON.stringify(https)},ws=${JSON.stringify(ws)};try{${code}}catch{}</script>`});
    }else await route.abort('blockedbyclient');
   });
   let error=null;try{await page.goto(origin,{timeout:5000})}catch(e){error=e.message.split('\n')[0]}
   await new Promise(resolve=>setTimeout(resolve,200));
   const executed=await page.locator('body').getAttribute('data-executed').catch(()=>null);
   const url=page.url();await context.close();
   results.push({repetition,name,type:'eseguita',browser:browser.version(),connections:connections-before,httpRequests:requests-beforeRequests,intercepted,url,executed,error});
  }}finally{await browser.close()}
 }
}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
await writeFile(process.argv[2] ?? 'renderer-probe.json',JSON.stringify(results,null,2));
console.log(JSON.stringify({cases:results.length,nonzero:results.filter(x=>x.connections>0).map(x=>({repetition:x.repetition,name:x.name,connections:x.connections,httpRequests:x.httpRequests}))}));
