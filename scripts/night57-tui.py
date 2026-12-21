from winpty import PtyProcess
import sys,os,time,threading,re,tempfile
from pathlib import Path
assert os.environ.get('ATOMIC_AGENT_N57_SMOKE')=='1'
root=Path(os.environ['ATOMIC_AGENT_STATE_DIR']).resolve()
root.mkdir(parents=True,exist_ok=True)
env={k:v for k,v in os.environ.items() if k not in ('NO_COLOR','CONTINUOUS_INTEGRATION') and not k.startswith('CI_')}
env.update(CI='false',TERM='xterm-256color',COLORTERM='truecolor',ATOMIC_AGENT_TUI_SKIP_LLAMA_SETUP='1',DO_NOT_TRACK='1',ATOMIC_AGENT_OFFLINE='1')
for i in range(int(sys.argv[2])):
 env['ATOMIC_AGENT_STATE_DIR']=tempfile.mkdtemp(dir=root)
 p=PtyProcess.spawn([str(Path(sys.argv[1]).resolve()),'tui'],env=env,dimensions=(40,120),cwd=str(root))
 buf=[]
 def read_frames():
  try:
   while p.isalive():buf.append(p.read(8192))
  except (EOFError,OSError):pass
 t=threading.Thread(target=read_frames,daemon=True)
 t.start()
 start=time.monotonic()
 try:
  while time.monotonic()-start<90:
   screen=re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]','',''.join(buf))
   if 'Cannot verify the CLI tool-child boundary' in screen: raise Exception('CLI boundary timeout')
   if not p.isalive():raise Exception('exit before frame')
   if len(screen.strip())>100 and any(x in screen.lower() for x in ('atomic','/help','model','setup','welcome','provider','llama')):
    print('TUI frame',i+1,round(time.monotonic()-start,2),flush=True)
    break
   time.sleep(0.1)
  else:raise Exception('no frame')
  p.write('\x03')
  time.sleep(0.5)
  if p.isalive():p.write('\x03')
  time.sleep(0.5)
 finally:
  if p.isalive():p.terminate(force=True)
  t.join(timeout=3)
  p.close(force=True)
