from pathlib import Path
import pty,sys,os,time,subprocess,tempfile,select,json,struct,termios,fcntl
if os.environ.get('ATOMIC_AGENT_SCENARIO_REPLAY_E2E')!='1' or sys.platform!='darwin': raise SystemExit(1)
def ps():
    rows={}
    for line in subprocess.check_output(['/bin/ps','-eo','pid=,ppid=,lstart=,state='],text=True).splitlines():
        p,pp,*cols=line.split()
        assert len(cols)==6
        if 'Z' not in cols[-1]: rows[int(p)]=(int(pp),' '.join(cols[:5]))
    assert os.getpid() in rows
    return rows
if len(sys.argv)>1:
    tag,tree=json.loads(sys.argv[1])
    time.sleep(10)
    now=ps()
    live=[p for p,b in tree if now.get(p,[0,None])[1]==b]
    print('TTY',json.dumps([tag,len(tree),tree[0][0] in live,len(live)]),flush=True)
    raise SystemExit()
def drive(side,index):
    work=tempfile.mkdtemp(dir=os.environ['RUNNER_TEMP'])
    try:
        marker=Path(work)/'ready'
        pid,fd=pty.fork()
        if pid==0:
            os.chdir(side)
            os.environ.update(ATOMIC_AGENT_STATE_DIR=work,ATOMIC_AGENT_ANALYTICS='off',DO_NOT_TRACK='1',TERM='xterm-256color',CI='true',MARKER=str(marker))
            os.execvp('node',['node','--import','tsx','--input-type=module','-e',"""setTimeout(()=>process.exit(88),45000).unref();
const {tuiCommand}=await import('./src/tui/tui-command.ts');process.exit(await tuiCommand(['--skip-llama-setup']));"""])
        fcntl.ioctl(fd,termios.TIOCSWINSZ,struct.pack("HHHH",36,120,0,0))
        tree=None;ready=None;trigger=None;second=False
        while True:
            if fd is None:time.sleep(.02)
            elif select.select([fd],[],[],.02)[0]:
                try:os.read(fd,65536)
                except OSError:pass
            result,status=os.waitpid(pid,os.WNOHANG)
            if result:break
            if ready is None and marker.exists(): ready=time.monotonic()
            if ready and not trigger and time.monotonic()-ready>1:
                root=int(marker.read_text())
                rows=ps()
                if root in rows:
                    ids=[root]
                    for parent in ids:ids.extend(k for k,(pp,b) in rows.items() if pp==parent and k not in ids)
                    tree=[(k,rows[k][1]) for k in ids]
                trigger=time.monotonic()
                if os.environ['MODE']=='ctrl':
                    os.write(fd,b'\x03')
                else:
                    os.close(fd);fd=None
            if fd and trigger and not second and time.monotonic()-trigger>.25:
                os.write(fd,b'\x03');second=True
        if fd:os.close(fd)
        tag=[side,index,os.waitstatus_to_exitcode(status),round(1000*(time.monotonic()-trigger)) if trigger else None]
        if tree:return subprocess.Popen([sys.executable,__file__,json.dumps([tag,tree])])
        print('MISSING',json.dumps(tag),flush=True)
    except Exception as e:
        print("MISSING",json.dumps([side,index,type(e).__name__]),flush=True)
jobs=[]
for side in ('control','patch'):
    f=Path(side)/'src/runtime/bootstrap.ts'
    s=f.read_text().replace('      executablePath: config.browser.executablePath,','      executablePath: process.env.ATOMIC_AGENT_TEST_CHROME_PATH,').replace('      headless: config.browser.headlessSetting ?? config.browser.headless,','      headless: true,')
    f.write_text(s.replace('  const { shutdown } = lifecycle;', '''  const { shutdown } = lifecycle;
  (globalThis as any).probe63=browserBackend;'''))
    f=Path(side)/'src/tui/tui-command.ts'
    f.write_text(f.read_text().replace('    await ink.waitUntilExit();','''    const probe = (globalThis as any).probe63;
    await probe.ensureReady();
    (await import("node:fs")).writeFileSync(process.env.MARKER!,String(probe.spawnedProc.pid));
    await ink.waitUntilExit();'''))
    for i in range(20):
        jobs.append(drive(side,i))
for j in jobs:
    if j:j.wait()

