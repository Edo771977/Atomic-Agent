import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(new URL('../../package.json',import.meta.url));
const {chromium}=require('playwright-core');const results=[];
for(const method of ['playwright-route','cdp-fetch']){
 const browser=await chromium.launch({executablePath:process.env.ATOMIC_AGENT_BROWSER_EXECUTABLE_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,chromiumSandbox:process.platform!=='win32' && process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX!=='1'});
 try{const page=await browser.newPage();let intercepted=0,error=null,response=null;
 if(method==='playwright-route'){await page.route('atomic-app://**',async route=>{intercepted++;await route.fulfill({status:200,headers:{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; sandbox allow-scripts"},body:'<p>Inert protocol fixture</p>'})});try{await page.goto('atomic-app://fixture/',{timeout:10000})}catch(e){error=e.message.split('\n')[0]}}
 else {const cdp=await page.context().newCDPSession(page);await cdp.send('Page.enable');await cdp.send('Fetch.enable',{patterns:[{urlPattern:'atomic-app://*',requestStage:'Request'}]});cdp.on('Fetch.requestPaused',async event=>{intercepted++;await cdp.send('Fetch.fulfillRequest',{requestId:event.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html'},{name:'Content-Security-Policy',value:"default-src 'none'; sandbox allow-scripts"}],body:Buffer.from('<p>Inert protocol fixture</p>').toString('base64')})});response=await cdp.send('Page.navigate',{url:'atomic-app://fixture/'});}
 results.push({method,type:'eseguita',browser:browser.version(),intercepted,error,response,url:page.url()});
 }finally{await browser.close()}
}
fs.writeFileSync(join(tmpdir(),'night12-renderer-probe.json'),JSON.stringify(results,null,2));console.log(results);
