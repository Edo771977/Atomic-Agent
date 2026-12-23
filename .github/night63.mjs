import { PlaywrightBackend } from './src/tools/browser/playwright-backend.ts'
import { spawnChrome } from './src/tools/browser/spawn-chrome.ts'
import { fork,execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { mkdtempSync,writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
if(process.platform!=='darwin'||process.env.ATOMIC_AGENT_SCENARIO_REPLAY_E2E!=='1')throw Error()
const base=mkdtempSync(join(tmpdir(),'Project space '))
const config={executablePath:process.env.ATOMIC_AGENT_TEST_CHROME_PATH,channel:'chrome',headless:true,userDataDir:join(base,'sub dir'),launchTimeoutMs:15000}
function table(){
 const rows=new Map()
 for(const line of execFileSync('/bin/ps',['-eo','pid=,ppid=,pgid=,lstart=,state='],{encoding:'utf8'}).trim().split('\n')){
 const a=line.trim().split(/\s+/)
 if(a.length!==9)throw Error()
 if(!a[8].includes('Z'))rows.set(+a[0],{pid:+a[0],ppid:+a[1],group:+a[2],birth:a.slice(3,8).join(' ')})
 }
 return rows
}
const log=(...a)=>console.log('RESULT '+JSON.stringify(a))
if(process.argv[2]){
 const b=new PlaywrightBackend(config)
 await b.ensureReady()
 process.send(b.spawnedProc.pid)
 process.once('message',signal=>{
 if(table().get(process.pid).group!==process.pid)throw Error()
 execFileSync('/bin/sh',['-c',signal==='SIGHUP'?'kill -HUP 0':'kill -INT 0'])
 })
}else{
 const samples=[]
 for(let i=0;i<20;i++){
 for(const signal of ['SIGINT','SIGHUP','SIGTERM','SIGKILL']){
 const c=fork(fileURLToPath(import.meta.url),['child'],{silent:true,detached:true})
 const exit=once(c,'exit')
 const root=await Promise.race([once(c,'message').then(a=>a[0]),exit.then(()=>null)])
 if(!root){log(i,signal,'start-error');continue}
 const before=table(),ids=new Set([root])
 for(const id of ids)for(const r of before.values())if(r.ppid===id)ids.add(r.pid)
 if(['SIGINT','SIGHUP'].includes(signal))c.send(signal)
 else c.kill(signal)
 const [code,sig]=await exit
 samples.push(sleep(10000).then(()=>{
 const now=table()
 const live=[...ids].filter(id=>before.has(id)&&now.get(id)?.birth===before.get(id).birth)
 log(i,signal,sig,code,before.has(root)?ids.size:null,before.has(root)?live.includes(root):null,before.has(root)?live.length:null)
 }))
 }
 for(const kind of ['ENOENT','EACCES']){
 const executablePath=join(base,kind)
 if(kind==='EACCES')writeFileSync(executablePath,'test',{mode:0o600})
 try{await spawnChrome({...config,executablePath,cdpPort:1,readinessTimeoutMs:500,args:[]});log(i,kind,'unexpected')}
 catch(e){log(i,kind,e.message.includes(kind))}
 }
 const b=new PlaywrightBackend({...config,userDataDir:join(base,'repeat '+i)})
 try{
 await b.ensureReady()
 const browser=b.context.browser()
 const closed=once(browser,'disconnected')
 const cdp=await browser.newBrowserCDPSession()
 await cdp.send('Browser.close').catch(()=>{})
 await closed
 await b.currentUrl()
 log(i,'reopen',b.context.browser()!==browser && b.context.browser().isConnected())
 }catch{log(i,'reopen',false)}
 finally{await b.shutdown({final:true})}
 }
 await Promise.all(samples)
}
