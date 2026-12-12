// Native opt-in hypotheses. Only booleans, operation status and durations leave this fixture.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn, fork } = require('node:child_process');
const [mode, ts] = process.argv.slice(2), started = performance.now();
const r = { mode, ok: false };
let finished = false;
const done = () => { if (finished) return; finished = true; r.elapsedMs = Math.round(performance.now() - started); process.stdout.write(JSON.stringify(r)); };
if (mode === 'runtime') {
  r.sameRuntime = process.execPath.toLowerCase() === 'c:\\program files\\nodejs\\node.exe';
  for (const [key, file] of Object.entries({ runtime: process.execPath, directory: path.dirname(process.execPath), cwd: process.cwd() })) {
    try { r[key] = !!fs.statSync(file); } catch (e) { r[key] = false; r[`${key}Error`] = e.code; }
  }
  r.ok = true; done();
} else if (mode === 'environment') {
  for (const [key, root] of Object.entries({ temp: os.tmpdir(), local: process.env.LOCALAPPDATA })) {
    let dir;
    try { dir = fs.mkdtempSync(path.join(root, 'AtomicA2-probe-')); fs.writeFileSync(path.join(dir, 'owned.txt'), 'owned'); r[key] = true; }
    catch (e) { r[key] = false; r[`${key}Error`] = e.code; }
    finally {
      if (dir) {
        const absolute = path.resolve(dir), parent = path.resolve(root);
        if (!absolute.startsWith(parent + path.sep) || !path.basename(absolute).startsWith('AtomicA2-probe-')) throw Error('Refuse cleanup outside owned probe');
        fs.rmSync(absolute, { recursive: true });
      }
    }
  }
  r.requiredEnvironment = ['SystemRoot', 'windir', 'SystemDrive', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'COMSPEC', 'PATH'].every(k => !!process.env[k]);
  r.ok = true; done();
} else if (mode === 'watch') {
  try { const watcher = fs.watch(path.join(process.cwd(), 'main.ts'), () => {}); watcher.close(); r.ok = true; }
  catch (e) { r.error = e.code; } done();
} else if (mode === 'lib') {
  try { r.ok = fs.readFileSync(path.join(ts, 'lib', 'lib.es5.d.ts')).length > 0; }
  catch (e) { r.error = e.code; } done();
} else if (['stdio', 'ipc', 'inherit', 'ignore'].includes(mode)) {
  process.stderr.write('A2-spawn:start\n');
  const child = mode === 'ipc'
    ? fork(path.join(process.cwd(), 'ipc-child.cjs'), [], { execArgv: ['--preserve-symlinks-main', '--preserve-symlinks'], silent: true, windowsHide: true })
    : spawn(process.execPath, ['--preserve-symlinks-main', '--preserve-symlinks', '-e', mode === 'stdio' ? 'process.stdout.write("ok")' : 'process.exit(0)'], { stdio: mode === 'stdio' ? ['pipe', 'pipe', 'pipe'] : mode, windowsHide: true });
  process.stderr.write('A2-spawn:ok\n');
  let text = '';
  child.stdout?.on('data', b => { text += b; });
  child.on('message', m => { r.message = m === 'owned'; });
  child.on('error', e => { r.error = e.code; done(); });
  child.on('close', code => { r.exitCode = code; r.ok = code === 0 && (mode === 'stdio' ? text === 'ok' : mode === 'ipc' ? r.message === true : true); done(); });
} else if (mode === 'pipe' || mode === 'localpipe') {
  const net = require('node:net');
  const pipe = '\\\\?\\pipe\\' + (mode === 'localpipe' ? 'LOCAL\\' : '') + 'uv\\AtomicA2-' + process.pid;
  const server = net.createServer(socket => socket.end());
  server.on('error', e => { r.error = e.code; done(); });
  server.listen(pipe, () => { r.ok = true; server.close(done); });
}
