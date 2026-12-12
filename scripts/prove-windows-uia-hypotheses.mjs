// Explicit own-window experiments; diagnostics only, no production reader.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runDiagnostic, executable, diagnosticEnvironment } from './windows-uia-diagnostics.mjs';
if (process.env.ATOMIC_AGENT_REQUIRE_WINDOWS_UIA !== '1') throw Error('Set ATOMIC_AGENT_REQUIRE_WINDOWS_UIA=1 for the own-window native experiment.');
if (process.platform !== 'win32') throw Error('A real Windows host is required.');
const [output] = process.argv.slice(2); if (!output) throw Error('Provide an evidence path.');
const original = readFileSync(new URL('./test-fixtures/windows-uia/ordinary-form.ps1', import.meta.url), 'utf8');
const rows = [];
async function fixture(source, run) {
  const proc = spawn(executable(), ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
  let pending = ''; const messages = [];
  proc.stdout.on('data', chunk => { pending += chunk; while (pending.includes('\n')) { const i = pending.indexOf('\n'); messages.push(JSON.parse(pending.slice(0, i))); pending = pending.slice(i + 1); } });
  const ready = async length => { const deadline = performance.now() + 15000; while (messages.length < length) { if (performance.now() > deadline || proc.exitCode !== null) throw Error('Own fixture not ready'); await new Promise(resolve => setTimeout(resolve, 20)); } return messages[length - 1]; };
  try { await run(proc, ready); }
  finally { if (proc.exitCode === null && proc.signalCode === null) { const exited = once(proc, 'exit'); execFileSync(join(diagnosticEnvironment().SystemRoot, 'System32/taskkill.exe'), ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); await exited; } proc.stdin.destroy(); proc.stdout.destroy(); }
}
const target = native => ({ ...native, sessionId: 'hypotheses', appId: 'fixture.editor', generation: 'own:1', mode: 'capture' });
const retain = (experiment, result, detail = {}) => { assert(!JSON.stringify(result.report).includes('InertUiaPasswordSentinel93m')); rows.push({ experiment, type: 'executed', ...detail, report: result.report }); writeFileSync(output, JSON.stringify(rows, null, 2) + '\n'); };
// One variable: selected root is constructed but not shown; stdin releases it.
const held = original.replace('[void]$f.Show()', '[Console]::Out.WriteLine((\'{"pid":\'+$PID+\',"window":\'+$f.Handle.ToInt64()+\'}\')); [Console]::Out.Flush(); [void][Console]::In.ReadLine(); [void]$f.Show()');
await fixture(held, async (proc, ready) => {
  const hidden = await ready(1), before = await runDiagnostic(target(hidden));
  retain('window-not-shown', before, { ordinaryFieldReadable: before.output.includes('Ordinary city') });
  proc.stdin.write('\n'); const shown = await ready(2), after = await runDiagnostic(target(shown));
  retain('same-window-shown', after, { ordinaryFieldReadable: after.output.includes('Ordinary city') });
  assert.equal(after.report.reason, 'none'); assert(after.output.includes('Ordinary city'));
});
// One variable: another OWN form receives activation, the selected root is unchanged.
const other = original.replace('[void]$f.Show()', "$other=[Windows.Forms.Form]::new(); $other.Text='Other own fixture'; $f.Add_Shown({$other.Show(); [void]$other.Activate()}); [void]$f.Show()");
await fixture(other, async (_proc, ready) => {
  const chosen = target(await ready(1)); const result = await runDiagnostic(chosen);
  retain('another-own-window-activation', result, { ordinaryFieldReadable: result.output.includes('Ordinary city'), activationObserved: false });
  assert.equal(result.report.reason, 'none'); assert(result.output.includes('Ordinary city'));
  for (const when of ['immediate', 'startup', 'tree']) {
    const cancellation = new AbortController();
    const pending = runDiagnostic(chosen, { signal: cancellation.signal, onPhase: phase => { if (phase === when) cancellation.abort(); } });
    if (when === 'immediate') cancellation.abort();
    const cancelled = await pending; retain('cancellation-' + when, cancelled); assert.equal(cancelled.report.reason, 'cancelled');
  }
  // Native stale-PID rejection. This does not claim an actual recycled HWND.
  const stale = await runDiagnostic({ ...chosen, pid: process.pid });
  retain('mismatched-process-window', stale, { recycledHandle: 'not executed' }); assert.notEqual(stale.report.reason, 'none');
});
