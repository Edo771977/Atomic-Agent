from pathlib import Path
import os,json,re,time,subprocess,sys,shutil,concurrent.futures as cf
mode=os.environ['MODE']
if os.environ.get('ATOMIC_AGENT_SCENARIO_REPLAY_E2E')!='1' or sys.platform!='darwin': raise SystemExit(1)
sides=['control','patch']
if mode=='exit':
    for side in sides:
        shutil.copy('patch/.github/night63.mjs',side+'/night63.mjs')
        p=subprocess.run(['node','--import','tsx','night63.mjs'],cwd=side,capture_output=True,text=True,timeout=900)
        for line in p.stdout.splitlines():
            if line.startswith('RESULT '): print(side,line,flush=True)
        print(side,'EXITCODE',p.returncode,flush=True)
    raise SystemExit()
for side in sides:
    f=Path(side)/'src/runtime/scenario-consumer-e2e.test.ts'
    s=f.read_text()
    i=s.index('    let runtime: Awaited')
    j=s.index('  }, 30000);',i)
    body=s[i:j]
    body=body.replace('    const start = performance.now();','''    const start = performance.now();
    const emit63 = (event: string, value: unknown = null) =>
      requireAppend(process.env.METRICS63!, JSON.stringify({round,event,value,t:Date.now()})+"\\n");
    emit63("start");
    const start63 = backend.ensureReady.bind(backend);
    vi.spyOn(backend,"ensureReady").mockImplementation(async () => {
      try { await start63(); }
      catch(e) { emit63("launch",kind63(e)); throw e; }
    });''')
    body=body.replace('      const result = await command("replay ordinary");','''      emit63("replay");
      const result = await command("replay ordinary");
      emit63("result",result.ok ? "ok" : kind63(result.text));''')
    body=body.replace('    } finally {\n      await runtime?.shutdown(); await backend.shutdown();','''    } catch (e) { emit63("failure",kind63(e)); throw e; }
    finally {
      const proc63 = (backend as unknown as {spawnedProc?: {pid:number}}).spawnedProc;
      emit63("root",proc63?.pid ?? null);
      if (proc63) {
        try {
          const ps = execFileSync("/bin/ps",["-ww","-eo","pid=,ppid=,pgid=,lstart=,state=,command="],{encoding:"utf8",maxBuffer:16777216});
          const rows=ps.trim().split("\\n").map(line=>{
            const c=line.trim().split(/\\s+/);
            if(c.length<9 || !/^\\d{4}$/.test(c[7]!)) throw Error("table");
            const kind=/(?:^|\\s)--type=(renderer|gpu-process|utility|zygote|broker|crashpad-handler)\\b/.exec(line)?.[1] ??
              (/--monitor-self|--database=/.test(line)?"crash-report":"other");
            return {pid:+c[0]!,parent:+c[1]!,group:+c[2]!,birth:c.slice(3,8).join(" "),kind};
          });
          const ids=new Set([proc63.pid]);
          for(const id of ids) for(const row of rows) if(row.parent===id) ids.add(row.pid);
          const tree=rows.filter(r=>ids.has(r.pid));
          if(tree.length!==ids.size)throw Error("root absent");
          emit63("tree",tree);
        } catch(e) {emit63("inventory",kind63(e));}
      }
      try {await runtime?.shutdown(); await backend.shutdown();}
      catch(e){emit63("shutdown",kind63(e));throw e;}
      finally {emit63("stopped");}''')
    assert 'emit63("stopped")' in body
    s=s[:i]+body+s[j:]+'''
import {appendFileSync as requireAppend} from "node:fs";
function kind63(e: unknown){
 const msg=e instanceof Error?e.message:String(e);
 return ["ENOENT","EPERM","EACCES","EBUSY","ENOTEMPTY","timeout","timed out","entro il tempo","Chrome exited","did not become ready","failed to spawn","closed","verifica","passo 1","passo 2","passo 3","root absent","table","expected false","expected true","expected","SQLITE","socket","connect"].find(k=>msg.toLowerCase().includes(k.toLowerCase()))??"other";
}
'''
    f.write_text(s)
def sample(rows,stop,offset):
    time.sleep(max(0,(stop+offset)/1000-time.time()))
    at=round(time.time()*1000)-stop
    try:
        table={}
        for line in subprocess.check_output(['/bin/ps','-eo','pid=,lstart=,state='],text=True).splitlines():
            pid,*rest=line.split()
            assert len(rest)==6
            table[int(pid)]=(' '.join(rest[:5]),'Z' in rest[5])
        assert os.getpid() in table
        return [at,[r['kind'] for r in rows if table.get(r['pid'])==(r['birth'],False)]]
    except Exception: return None
def watch(side,n,i):
    output=Path(os.environ['RUNNER_TEMP'])/f'{side}-{n}-{mode}-{i}'
    output.write_text('')
    cmd=['node','node_modules/vitest/vitest.mjs','run','src/runtime/scenario-consumer-e2e.test.ts','-t',f'live check {mode} round ']
    with output.with_suffix('.log').open('w') as log:
        proc=subprocess.Popen(cmd,cwd=side,env=dict(os.environ,METRICS63=str(output)),stdout=log,stderr=subprocess.STDOUT)
        events={};futures={}
        while True:
            for l in output.read_text().splitlines():
                try: row=json.loads(l)
                except ValueError: continue
                r=row['round']; e=events.setdefault(r,{})
                e[row['event']]=row['value']
                if row['event']=='stopped' and e.get('tree') and r not in futures:
                    futures[r]=[pool.submit(sample,e['tree'],row['t'],ms) for ms in [100,250,500,1000,3000,10000]]
            if proc.poll()!=None:break
            time.sleep(.015)
    text=re.sub(r'\x1b\[[0-9;]*m','',output.with_suffix('.log').read_text())
    rows={r['round']:r for r in map(json.loads,re.findall(r'CHECK_METRIC (\{.*\})',text))}
    for r,e in events.items():
        tree=e.pop('tree',[])
        root=e.pop('root',None)
        group=next((x['group'] for x in tree if x['pid']==root),None)
        e['outside']=[[x['kind'],x['group'],group] for x in tree if x['group']!=group]
        print('OBS',json.dumps([side,n,i,r,e,len(tree),[v.result() for v in futures.get(r,[])],rows.get(r,{}).get('residual')]),flush=True)
    print('END',side,n,i,proc.returncode,len(events),len(rows),text.count(' FAIL '),text.count('timed out'),flush=True)
with cf.ThreadPoolExecutor(128) as pool:
    for n in [1,3,5]:
        for side in (sides if n!=3 else sides[::-1]):
            jobs=[pool.submit(watch,side,n,i) for i in range(n)]
            for j in jobs:j.result()
