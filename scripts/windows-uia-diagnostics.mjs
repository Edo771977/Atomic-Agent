// Test-only reader diagnostics. Never imported by the runtime or registered as a tool.
import { spawn, execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { win32 } from 'node:path';
import { tmpdir } from 'node:os';

const phases = new Set(['startup', 'ready', 'window', 'identity', 'tree', 'serialization', 'exit']);
const reasons = new Set(['none', 'invalid-target', 'window-unavailable', 'identity-refused', 'tree-refused', 'serialization-refused', 'helper-refused']);
export function parseDiagnostic(line) {
  try {
    const row = JSON.parse(line);
    if (Object.keys(row).sort().join() !== 'elapsedMs,phase,reason' || !phases.has(row.phase) || !reasons.has(row.reason) || !Number.isSafeInteger(row.elapsedMs) || row.elapsedMs < 0 || row.elapsedMs > 60000) return null;
    return { phase: row.phase, elapsedMs: row.elapsedMs, reason: row.reason };
  } catch { return null; }
}
export function summarizeRun(events, { code, elapsedMs, refused, bytes }) {
  return { code, elapsedMs, reason: refused ?? (code !== 0 ? 'helper-refused' : events.at(-1)?.phase !== 'exit' ? 'diagnostic-missing' : events.at(-1).reason), lastPhase: events.at(-1)?.phase ?? 'startup', bytes, events };
}
export function diagnosticEnvironment(source = process.env) {
  const system = source.SystemRoot ?? source.SYSTEMROOT ?? 'C:\\Windows';
  return { SystemRoot: system, WINDIR: system, PATH: win32.join(system, 'System32'), TEMP: tmpdir(), TMP: tmpdir(), PSModulePath: win32.join(system, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules') };
}
export const executable = () => win32.join(diagnosticEnvironment().SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
export const helperSource = () => readFileSync(new URL('./test-fixtures/windows-uia/diagnostic-reader.ps1', import.meta.url), 'utf8');

export async function runDiagnostic(target, { signal = new AbortController().signal, source = helperSource(), onPhase } = {}) {
  signal.throwIfAborted();
  const started = performance.now();
  return new Promise(resolve => {
    const child = spawn(executable(), ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], { windowsHide: true, shell: false, env: diagnosticEnvironment(), stdio: ['pipe', 'pipe', 'pipe'] });
    const events = [], chunks = [], hostEvents = []; let size = 0, pending = '', refused, killing, firstDiagnosticMs;
    const hostPhase = phase => hostEvents.push({ phase, elapsedMs: Math.round(performance.now() - started) });
    const stop = reason => {
      refused ??= reason;
      hostPhase(reason);
      if (killing || !child.pid || child.exitCode !== null) return;
      killing = true;
      execFile(win32.join(diagnosticEnvironment().SystemRoot, 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 2000 }, error => { if (error) child.kill(); });
    };
    const cancel = () => stop('cancelled');
    let timer = setTimeout(() => stop('startup-timeout'), 15000), readyMs, lastHelperMs = -1;
    const budget = row => {
      if (row.elapsedMs < lastHelperMs) { stop('invalid-diagnostic'); return; }
      lastHelperMs = row.elapsedMs;
      if (row.phase === 'ready') {
        if (readyMs !== undefined) { stop('invalid-diagnostic'); return; }
        readyMs = row.elapsedMs; clearTimeout(timer); timer = setTimeout(() => stop('timeout'), 5000);
      }
      if (row.phase === 'exit') {
        if (readyMs === undefined) { stop('invalid-diagnostic'); return; }
        if (row.elapsedMs - readyMs > 5000) stop('timeout');
        clearTimeout(timer); timer = setTimeout(() => stop('exit-timeout'), 5000);
      }
    };
    hostPhase('spawn-called'); child.once('spawn', () => hostPhase('spawned'));
    signal.addEventListener('abort', cancel, { once: true });
    child.stdout.on('data', chunk => { size += chunk.length; if (size > 65536) stop('output-bound'); else chunks.push(chunk); });
    child.stderr.on('data', chunk => {
      pending += String(chunk);
      if (pending.length > 8192) { pending = ''; stop('diagnostic-bound'); return; }
      while (pending.includes('\n')) {
        const index = pending.indexOf('\n'), line = pending.slice(0, index).trim(); pending = pending.slice(index + 1);
        const row = parseDiagnostic(line);
        if (row && events.length < 32) { firstDiagnosticMs ??= Math.round(performance.now() - started); events.push(row); budget(row); hostPhase('received-' + row.phase); onPhase?.(row.phase); }
        else stop('invalid-diagnostic');
      }
    });
    child.stdin.on('error', () => stop('stdin-refused'));
    child.stdout.on('end', () => hostPhase('stdout-end'));
    child.once('exit', () => hostPhase('process-exit'));
    child.on('error', () => { refused ??= 'spawn-refused'; });
    child.once('close', code => {
      clearTimeout(timer); signal.removeEventListener('abort', cancel);
      if (pending.trim()) refused ??= 'invalid-diagnostic';
      hostPhase('close');
      const report = { ...summarizeRun(events, { code, elapsedMs: Math.round(performance.now() - started), refused, bytes: size }), firstDiagnosticMs: firstDiagnosticMs ?? null, hostEvents };
      resolve({ report, output: report.reason === 'none' ? Buffer.concat(chunks).toString('utf8') : '' });
    });
    child.stdin.end(JSON.stringify(target));
    if (signal.aborted) cancel();
  });
}
