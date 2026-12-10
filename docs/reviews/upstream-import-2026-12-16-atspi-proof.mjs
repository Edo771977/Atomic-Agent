import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const repo=process.cwd();
const {createLinuxScreenAdapter}=await import(pathToFileURL(repo+'/src/tools/os/screen/screen-linux-adapter.ts').href);
const {captureLinuxAtspi}=await import(pathToFileURL(repo+'/src/tools/os/screen/screen-linux-atspi.ts').href);
const {ApprovalGate}=await import(pathToFileURL(repo+'/src/approval/approval-gate.ts').href);
const gtk=String.raw`import gi
gi.require_version("Gtk","3.0")
from gi.repository import Gtk,GLib
w=Gtk.Window(title="Atomic inert fixture editor")
w.set_default_size(380,200)
b=Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=8)
for name,value,password in [("Ordinary city","a/b // 1/2 react/jsx-runtime https://example.test ",False),("Password","inert-password-value",True),("InertAgentCredential9m","InertAgentCredential9m",False)]:
    e=Gtk.Entry();e.set_visibility(not password);e.set_text(value);e.get_accessible().set_name(name);b.pack_start(e,True,True,0)
b.pack_start(Gtk.Button(label="Salva città"),True,True,0)
w.add(b);w.show_all()
GLib.idle_add(lambda: (print("READY",flush=True),False)[1])
Gtk.main()
`;
const child=spawn('/usr/bin/python3',['-I','-c',gtk],{env:{...process.env,NO_AT_BRIDGE:'0'},stdio:['ignore','pipe','pipe']});
let stderr='';child.stderr.on('data',d=>{stderr=(stderr+d).slice(-4096)});
try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('GTK readiness timeout '+stderr)),15000);child.stdout.on('data',d=>{if(String(d).includes('READY')){clearTimeout(timer);resolve()}});child.once('exit',()=>{clearTimeout(timer);reject(Error('GTK exited '+stderr))})});
 const ready=String.raw`import gi,sys,time
gi.require_version("Atspi","2.0")
from gi.repository import Atspi
deadline=time.monotonic()+15
while time.monotonic()<deadline:
    d=Atspi.get_desktop(0);d.clear_cache()
    for i in range(d.get_child_count()):
        a=d.get_child_at_index(i)
        if a and a.get_process_id()==int(sys.argv[1]) and a.get_child_count()>0:sys.exit(0)
    time.sleep(0.05)
raise RuntimeError("Selected GTK app did not register")
`;
 await promisify(execFile)('/usr/bin/python3',['-I','-c',ready,String(child.pid)],{timeout:20000,env:process.env});
 const target={sessionId:'fixture',appId:'fixture.editor',generation:'window:1',pid:child.pid,window:0};
 const ctx={sessionId:'fixture',workingDir:repo,stepIndex:0,signal:new AbortController().signal};
 const gate=new ApprovalGate({level:5,emit:r=>gate.resolve({approvalId:r.approvalId,approved:true})});
 process.env.OPENAI_API_KEY='InertAgentCredential9m';
 const results=[];let raw;
 const adapter=createLinuxScreenAdapter({enabled:true,approval:{approvals:gate,approvalRequired:true},target:()=>target,
   capture:async(t,s)=>{raw=await captureLinuxAtspi(t,s);return raw}});
 for(let i=1;i<=20;i++){
   const result=await adapter.snapshot(ctx), text=JSON.stringify(result);
   if(!text.includes('Ordinary city')||!text.includes('Salva città')||text.includes('inert-password-value')||text.includes('InertAgentCredential9m')||!text.includes('redacted'))throw Error('Native GTK snapshot boundary failed '+text);
   if(Object.keys(result.snapshot).sort().join()!=='appId,elements,generation,sessionId,version')throw Error('Owner projection');
   const cancel=new AbortController();let cancelled=false;
   const cancelledAdapter=createLinuxScreenAdapter({enabled:true,approval:{approvals:gate,approvalRequired:true},target:()=>target,
     capture:async(t,s)=>{const pending=captureLinuxAtspi(t,s);cancel.abort();return pending}});
   try{await cancelledAdapter.snapshot({...ctx,signal:cancel.signal})}catch{cancelled=cancel.signal.aborted}
   if(!cancelled)throw Error('Native capture cancellation failed');
   results.push({i,elements:result.snapshot.elements.length,truncated:result.truncated,cancelled});
 }
 await fs.writeFile('/tmp/night12-c-native.json',JSON.stringify({type:'eseguita',iterations:results,fixture:'Own GTK3/Xvfb/AT-SPI application',humanDecision:'simulated via ApprovalGate fixture'},null,2));
 console.log('Native GTK AT-SPI',results.length,'runs passed');
}finally{
 if(child.exitCode===null&&child.signalCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exited}
 child.stdout.destroy();child.stderr.destroy();
}
