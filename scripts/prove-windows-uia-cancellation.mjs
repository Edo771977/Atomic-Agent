// Explicit own-window cancellation/audit only. Never imported by the runtime.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runDiagnostic, executable, diagnosticEnvironment, helperSource } from './windows-uia-diagnostics.mjs';
if (process.platform !== 'win32' || process.env.ATOMIC_AGENT_REQUIRE_WINDOWS_UIA !== '1') throw Error('Explicit Windows own-window opt-in required');
const [output] = process.argv.slice(2); if (!output) throw Error('Evidence path required');
const source = readFileSync(new URL('./test-fixtures/windows-uia/ordinary-form.ps1', import.meta.url), 'utf8');
const fixture = spawn(executable(), ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
const audit = String.raw`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Management
$t=ConvertFrom-Json ([Console]::In.ReadToEnd()); $q=[System.Management.ManagementObjectSearcher]::new('SELECT CommandLine FROM Win32_Process WHERE Name=''powershell.exe''')
try{$n=0;foreach($p in $q.Get()){if($p.CommandLine -and $p.CommandLine.Contains($t.encoded)){$n++}};[Console]::Out.Write($n)}finally{$q.Dispose()}`;
const remaining = () => Number(execFileSync(executable(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(audit, 'utf16le').toString('base64')], { input: JSON.stringify({ encoded: Buffer.from(helperSource(), 'utf16le').toString('base64') }), env: diagnosticEnvironment(), encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['pipe', 'pipe', 'ignore'] }).trim());
const rows = [];
try {
  const native = await new Promise((resolve, reject) => {
    let raw = ''; const timer = setTimeout(() => reject(Error('Own fixture unavailable')), 15000);
    fixture.stdout.on('data', chunk => { raw += chunk; if (raw.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(raw.trim())); } });
    fixture.once('error', () => { clearTimeout(timer); reject(Error('Own fixture unavailable')); });
  });
  for (let iteration = 1; iteration <= 20; iteration++) {
    const cancel = new AbortController();
    const result = await runDiagnostic({ ...native, mode: 'capture', sessionId: 'cancel-fixture', appId: 'own', generation: 'own:1' }, { signal: cancel.signal, onPhase: phase => { if (phase === 'ready') cancel.abort(); } });
    const helpersRemaining = remaining();
    rows.push({ iteration, type: 'executed', reason: result.report.reason, helpersRemaining, report: result.report });
    writeFileSync(output, JSON.stringify(rows, null, 2) + '\n');
    assert.equal(result.report.reason, 'cancelled'); assert.equal(helpersRemaining, 0); assert.equal(result.output, '');
  }
} finally {
  if (fixture.exitCode === null && fixture.signalCode === null) {
    const done = once(fixture, 'exit'); execFileSync(join(diagnosticEnvironment().SystemRoot, 'System32/taskkill.exe'), ['/PID', String(fixture.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); await done;
  }
  fixture.stdout.destroy();
}
