from pathlib import Path
import sys,os,subprocess,re,json
if os.environ.get('ATOMIC_AGENT_SCENARIO_REPLAY_E2E')!='1' or sys.platform!='darwin': raise SystemExit(1)
target='src/runtime/scenario-consumer-e2e.test.ts'
s=Path('original',target).read_text()
s=s.replace('    const valueStates: string[] = [];','''    const category=(e:unknown)=>{
      const m=e instanceof Error?e.message:String(e);
      return ["ENOENT","EACCES","EPERM","ENOTEMPTY","EBUSY","SQLITE","timeout","timed out","entro il tempo","Chrome exited","did not become ready","failed to spawn","closed","verifica","passo 1","passo 2","passo 3","expected","socket","connect"].find(k=>m.toLowerCase().includes(k.toLowerCase()))??"other";
    };
    const ready63=backend.ensureReady.bind(backend);
    vi.spyOn(backend,"ensureReady").mockImplementation(async()=>{
      try{await ready63();console.info("COLD63 started");}
      catch(e){console.info("COLD63 launch-"+category(e));throw e;}
    });
    const valueStates: string[] = [];''')
s=s.replace('      const result = await command("replay ordinary");','''      const result = await command("replay ordinary");
      console.info("COLD63 replay-"+(result.ok?"ok":category(result.text)));''')
s=s.replace('      const track = observeMac(backend, mode, round);','''      const track = observeMac(backend, mode, round);
      console.info("COLD63 "+(track?"observed":"absent"));''')
s=s.replace('if (!proc?.pid) return;', 'if (!proc?.pid) { console.info("COLD63 no-handle"); return; }').replace('if (!table.has(root)) return;', 'if (!table.has(root)) { console.info("COLD63 no-root"); return; }')
s=s.replace('  } catch { return; }\n}', '  } catch { console.info("COLD63 inventory");return; }\n}')
assert s.count('COLD63')>=6
for side in ('original','control'):Path(side,target).write_text(s)
subprocess.run(['npm','ci','--no-fund','--no-audit'],cwd='original',check=True,capture_output=True)
for wave in range(4):
    for side in (('original','control') if wave%2==0 else ('control','original')):
        procs=[]
        for i in range(5):
            out=Path(os.environ['RUNNER_TEMP'])/f'{side}-{wave}-{i}.log'
            with out.open('w') as stream:
                p=subprocess.Popen(['node','node_modules/vitest/vitest.mjs','run',target,'-t','live check value-ok round 1$'],cwd=side,stdout=stream,stderr=subprocess.STDOUT)
            procs.append((p,out))
        for i,(p,out) in enumerate(procs):
            result=p.wait()
            log=re.sub(r'\x1b\[[0-9;]*m','',out.read_text())
            events=re.findall(r'COLD63 ([a-z0-9 -]+)',log)
            print('COLD',json.dumps([side,wave,i,result,events,log.count('MAC_EXIT {'),log.count('CHECK_METRIC {'),'Hook timed out' in log,'Test timed out' in log]),flush=True)
