#!/usr/bin/env node
// Issue #106: sample a process's memory from outside, every second, into
// NDJSON, and stop it once its private memory passes a limit, long before
// the machine runs out. The process is a command run here (after `--`,
// with this script's stdin, stdout and stderr) or one already running
// (`--pid`). Its children are counted too: a launcher (a .cmd shim) may
// start the process that grows.
//
//   node scripts/sample-run-memory.mjs --output samples.ndjson [--stop-private-mb N] [--interval-ms 1000] -- <command> [args...]
//   node scripts/sample-run-memory.mjs --output samples.ndjson [--stop-private-mb N] --pid <pid>
//
// Windows: a Job Object tracks descendants across launcher exits. Code 5
// means monitoring or verified termination was unavailable. Linux:
// /proc/<pid>/status (resident VmRSS; private RssAnon + VmSwap). macOS: ps
// (resident only, private null). Exit: the command's own code (1 when it
// ended on a signal), 0 when an attached process ends, 4 when stopped over
// the limit, 2 on a usage error. No additional npm dependencies.
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, existsSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs';
import { delimiter, extname, isAbsolute, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: sample-run-memory.mjs --output <file> [--stop-private-mb N] [--interval-ms N] (--pid <pid> | -- <command> [args...])';
export const STOPPED_EXIT = 4;
const MB = 1024 * 1024;

export function parseArgs(argv) {
  const opts = { output: null, stopPrivateMb: null, intervalMs: 1000, pid: null, command: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') { opts.command = argv.slice(i + 1); break; }
    const value = argv[i + 1];
    i += 1;
    if (arg === '--output') opts.output = value ?? null;
    else if (arg === '--stop-private-mb') opts.stopPrivateMb = Number(value);
    else if (arg === '--interval-ms') opts.intervalMs = Number(value);
    else if (arg === '--pid') opts.pid = Number(value);
    else return { error: `unknown argument ${arg}` };
  }
  if (!opts.output) return { error: '--output is required' };
  if (opts.stopPrivateMb !== null && !(Number.isFinite(opts.stopPrivateMb) && opts.stopPrivateMb > 0)) return { error: '--stop-private-mb takes a number of MB above 0' };
  if (!(Number.isInteger(opts.intervalMs) && opts.intervalMs >= 50)) return { error: '--interval-ms takes an integer of at least 50' };
  if ((opts.pid === null) === (opts.command === null || opts.command.length === 0)) return { error: 'give either --pid or a command after --' };
  if (opts.pid !== null && !(Number.isInteger(opts.pid) && opts.pid > 0)) return { error: '--pid takes a process id' };
  return opts;
}

// --- Linux: /proc --------------------------------------------------------

function linuxStatus(pid) {
  let text;
  try { text = readFileSync(`/proc/${pid}/status`, 'utf8'); } catch { return null; }
  const field = (name) => {
    const m = new RegExp(`^${name}:\\s+(\\S+)`, 'm').exec(text);
    return m ? m[1] : null;
  };
  if (field('State') === 'Z') return null;
  const kb = (name) => Number(field(name) ?? 0) * 1024;
  return { pid, ppid: Number(field('PPid')), name: field('Name'), privateBytes: kb('RssAnon') + kb('VmSwap'), residentBytes: kb('VmRSS') };
}

function linuxChildren(pid) {
  const children = [];
  let tasks = [];
  try { tasks = readdirSync(`/proc/${pid}/task`); } catch { return children; }
  for (const tid of tasks) {
    try {
      for (const c of readFileSync(`/proc/${pid}/task/${tid}/children`, 'utf8').trim().split(/\s+/)) if (c) children.push(Number(c));
    } catch { /* thread gone */ }
  }
  return children;
}

function linuxTree(root) {
  // /proc/<pid>/task/<tid>/children depends on the kernel's procfs
  // configuration. Fall back to parent IDs when that index is absent.
  if (!existsSync(`/proc/self/task/${process.pid}/children`)) {
    const rows = readdirSync('/proc')
      .filter((entry) => /^\d+$/.test(entry))
      .map((entry) => linuxStatus(Number(entry)))
      .filter((row) => row !== null);
    return treeOf(rows, root);
  }
  const out = [];
  const queue = [root];
  const seen = new Set();
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const status = linuxStatus(pid);
    if (status === null) continue;
    out.push(status);
    queue.push(...linuxChildren(pid));
  }
  return out;
}

// --- macOS: ps -------------------------------------------------------------

function psTree(root) {
  const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm='], { encoding: 'utf8' });
  const rows = (r.stdout ?? '').split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), name: m[4].trim(), privateBytes: null, residentBytes: Number(m[3]) * 1024 }));
  return treeOf(rows, root);
}

function treeOf(rows, root) {
  const out = [];
  const queue = [root];
  const seen = new Set();
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const row = rows.find((r) => r.pid === pid);
    if (!row) continue;
    out.push(row);
    for (const r of rows) if (r.ppid === pid && r.pid !== pid) queue.push(r.pid);
  }
  return out;
}

// --- Windows: assign the suspended command to a private Job Object ----------
function quoteWindows(value) {
  // Standard Windows argv escaping. cmd.exe uses its own quoting below.
  return '"' + value.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&') + '"';
}

function guardFailure(step, result) {
  // Node exposes libuv errors for spawn failures, not GetLastError().
  const code = result.error?.code ?? result.code;
  const detail = code ? 'node=' + code : 'exit=' + result.status;
  process.stderr.write('sample-run-memory: ' + step + ' failed, win32=n/a, ' + detail + '\n');
  return 5;
}

function windowsGuard(opts) {
  const started = Date.now();
  const system = process.env.SystemRoot;
  let dir, step = 'create temporary directory';
  try {
    dir = mkdtempSync(join(tmpdir(), 'atomic-memory-'));
    const helper = join(dir, 'guard.exe');
    step = 'compile guard';
    const runtime = process.arch === 'ia32' ? 'Framework' : 'Framework64';
    const compiler = join(system, 'Microsoft.NET', runtime, 'v4.0.30319', 'csc.exe');
    const source = fileURLToPath(new URL('./windows-memory-guard.cs', import.meta.url));
    const build = spawnSync(compiler, ['/nologo', '/noconfig', '/r:System.dll', '/r:System.Core.dll',
      '/r:System.Web.Extensions.dll', '/out:' + helper, source], { cwd: dir, windowsHide: true });
    if (build.status !== 0) return guardFailure(step, build);
    let file = '', line = '';
    if (opts.command) {
      const [command, ...args] = opts.command;
      let launch;
      try { launch = windowsLaunch(command, args); }
      catch {
        process.stderr.write('sample-run-memory: cannot pass the supplied arguments to cmd.exe safely.\n');
        return 2;
      }
      if (launch.shell) {
        file = join(system, 'System32', 'cmd.exe');
        line = quoteWindows(file) + ' /d /s /c "' + [launch.file, ...launch.args].join(' ') + '"';
      } else {
        file = resolvePath(launch.file);
        line = [file, ...args].map(quoteWindows).join(' ');
      }
    }
    const limit = opts.stopPrivateMb === null ? -1 : Math.round(opts.stopPrivateMb * MB);
    step = 'launch guard';
    const guard = spawnSync(helper, [resolvePath(opts.output), String(started), String(opts.intervalMs),
      String(limit), String(opts.pid ?? 0), file, line, opts.command?.[0] ?? '', String((opts.command?.length ?? 1) - 1)],
      { stdio: 'inherit' });
    if (guard.status !== null && guard.status >= 0) return guard.status;
    return guardFailure(step, guard);
  } catch (error) {
    return guardFailure(step, error);
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Each interval, `onSample(rows)` with the tree under `root` (empty once it is gone). Returns a stop. */
function startSampling(root, intervalMs, onSample) {
  const read = process.platform === 'linux' ? linuxTree : psTree;
  const tick = () => onSample(read(root));
  tick();
  const timer = setInterval(tick, intervalMs);
  return () => clearInterval(timer);
}

function killTree(rows, root) {
  for (const row of [...rows].reverse()) {
    try { process.kill(row.pid, 'SIGKILL'); } catch { /* gone */ }
  }
  try { process.kill(root, 'SIGKILL'); } catch { /* gone */ }
}

/** Windows cannot spawn a .cmd/.bat without a shell: find what `command` names on PATH. */
function windowsLaunch(command, args) {
  const exts = (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const candidates = (name) => (extname(name) ? [name] : exts.map((e) => name + e));
  const dirs = isAbsolute(command) || command.includes('\\') || command.includes('/') ? [''] : ['', ...(process.env.PATH ?? '').split(delimiter)];
  for (const dir of dirs) {
    for (const file of candidates(dir ? join(dir, command) : command)) {
      if (!existsSync(file)) continue;
      if (!/\.(cmd|bat)$/i.test(file)) return { file, args, shell: false };
      const bad = args.find((a) => /["%]/.test(a));
      if (bad !== undefined) throw new Error(`cannot pass ${JSON.stringify(bad)} through cmd.exe to ${file}`);
      return { file: `"${file}"`, args: args.map((a) => `"${a}"`), shell: true };
    }
  }
  return { file: command, args, shell: false };
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if ('error' in opts) {
    process.stderr.write(`sample-run-memory: ${opts.error}\n${USAGE}\n`);
    return 2;
  }
  if (process.platform === 'win32') return windowsGuard(opts);
  const fd = openSync(opts.output, 'a');
  const started = Date.now();
  const write = (record) => { try { writeSync(fd, `${JSON.stringify({ elapsedMs: Date.now() - started, ...record })}\n`); } catch { /* full disk */ } };
  const limitBytes = opts.stopPrivateMb === null ? null : Math.round(opts.stopPrivateMb * MB);

  let child = null;
  let root = opts.pid;
  if (opts.command !== null) {
    const [command, ...args] = opts.command;
    let launch;
    try {
      launch = { file: command, args, shell: false };
    } catch (err) {
      process.stderr.write(`sample-run-memory: ${err.message}\n`);
      return 2;
    }
    child = spawn(launch.file, launch.args, { stdio: 'inherit', shell: launch.shell });
    root = child.pid;
    if (root === undefined) {
      const err = await new Promise((r) => child.once('error', r));
      process.stderr.write(`sample-run-memory: cannot start ${command}: ${err.message}\n`);
      return 2;
    }
  }
  write({ kind: 'start', pid: root, attached: child === null, platform: process.platform, intervalMs: opts.intervalMs, stopPrivateBytes: limitBytes, ...(child ? { program: opts.command[0], argCount: opts.command.length - 1 } : {}) });

  return new Promise((resolve) => {
    let stopped = false;
    let finished = false;
    let stopSampling = () => {};
    const finish = (code, signal = null) => {
      if (finished) return;
      finished = true;
      stopSampling();
      write({ kind: 'end', code, signal });
      resolve(stopped ? STOPPED_EXIT : code ?? 1);
    };
    if (child) child.on('exit', (code, signal) => finish(code ?? (signal ? 1 : 0), signal));
    stopSampling = startSampling(root, opts.intervalMs, (rows) => {
      if (finished) return;
      if (rows.length === 0) {
        if (!child) finish(0);
        return;
      }
      const sum = (key) => (rows.some((r) => r[key] === null) ? null : rows.reduce((n, r) => n + r[key], 0));
      const privateBytes = sum('privateBytes');
      const residentBytes = sum('residentBytes');
      const record = { pid: root, privateBytes, residentBytes, processes: rows };
      write({ kind: 'sample', ...record });
      const measured = privateBytes ?? residentBytes;
      if (stopped || limitBytes === null || measured <= limitBytes) return;
      stopped = true;
      write({ kind: 'stop', reason: 'private-over-limit', limitBytes, ...record });
      process.stderr.write(`sample-run-memory: private memory ${(measured / MB).toFixed(0)} MB is over ${opts.stopPrivateMb} MB; stopping pid ${root} and its children\n`);
      killTree(rows, root);
      if (!child) finish(STOPPED_EXIT);
    });
  });
}

// Run only as a script; the test imports nothing that starts sampling.
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(resolvePath(process.argv[1]), fileURLToPath(import.meta.url))) {
  main().then((code) => process.exit(code), (err) => { process.stderr.write(`sample-run-memory: ${err.stack ?? err}\n`); process.exit(1); });
}
