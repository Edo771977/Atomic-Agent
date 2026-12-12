// Explicit Windows-only experiment, never an automatic test or runtime consumer.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { ApprovalGate } from '../src/approval/approval-gate.ts';
import { requireApproval } from '../src/approval/dangerous-tool.ts';
import { approvalRequestPayload } from '../src/sidecar/approval-payload.ts';
import { parseScreenElementSnapshot } from '../src/tools/os/screen/screen-element-contract.ts';
import { createScenarioStore } from '../src/tools/browser/scenario-store.ts';
import { ToolRegistry } from '../src/tools/tool-registry.ts';
import { runDiagnostic, executable, diagnosticEnvironment, helperSource } from './windows-uia-diagnostics.mjs';

if (process.env.ATOMIC_AGENT_REQUIRE_WINDOWS_UIA !== '1') throw Error('Set ATOMIC_AGENT_REQUIRE_WINDOWS_UIA=1 for the own-window native experiment.');
if (process.platform !== 'win32') throw Error('A real Windows host is required.');
const [output, series = '1', count = '20'] = process.argv.slice(2);
if (!output) throw Error('Provide an evidence file.');
const sentinel = 'InertUiaPasswordSentinel93m';
const root = mkdtempSync(join(tmpdir(), 'Atomic UIA città '));
assert(resolve(root).startsWith(resolve(tmpdir()) + sep));
const directory = join(root, 'nested app with spaces'); mkdirSync(directory);
const fixtureSource = readFileSync(new URL('./test-fixtures/windows-uia/ordinary-form.ps1', import.meta.url), 'utf8');
writeFileSync(join(directory, 'ordinary form.ps1'), fixtureSource, 'utf8');
const rows = []; let fixture, drive;
const reports = [];
const capture = async (target, mode, options) => {
  const result = await runDiagnostic({ ...target, mode }, options); reports.push({ mode, ...result.report });
  assert.equal(result.report.reason, 'none'); return result.output;
};
const audit = String.raw`$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName System.Management
$t=ConvertFrom-Json ([Console]::In.ReadToEnd())
$q=[System.Management.ManagementObjectSearcher]::new(('SELECT ProcessId,CommandLine FROM Win32_Process WHERE ParentProcessId='+[int]$t.parent))
try { $count=0; foreach($p in $q.Get()) { if($p.CommandLine -and $p.CommandLine.Contains($t.encoded)) { $count++ } }; [Console]::Out.Write($count) } finally { $q.Dispose() }`;
const remaining = () => Number(execFileSync(executable(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(audit, 'utf16le').toString('base64')], { input: JSON.stringify({ parent: process.pid, encoded: Buffer.from(helperSource(), 'utf16le').toString('base64') }), env: diagnosticEnvironment(), encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['pipe', 'pipe', 'ignore'] }).trim());
const stopFixture = async () => {
  if (!fixture || fixture.exitCode !== null || fixture.signalCode !== null) return;
  const exited = once(fixture, 'exit');
  execFileSync(join(diagnosticEnvironment().SystemRoot, 'System32/taskkill.exe'), ['/PID', String(fixture.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  await exited;
};
try {
  for (let iteration = 1; iteration <= Number(count); iteration++) {
    reports.length = 0;
    try {
    const mode = (iteration - 1) % 4;
    let work = directory;
    if (mode === 1) { work = join(root, 'internal alias'); if (!existsSync(work)) symlinkSync(directory, work, 'junction'); }
    if (mode === 2) {
      const path = join(root, 'short.vbs'); writeFileSync(path, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
      work = execFileSync('cscript.exe', ['//Nologo', path, directory], { encoding: 'utf8', windowsHide: true }).trim(); assert(work.includes('~'));
    }
    if (mode === 3) { drive = ['X:', 'Y:', 'Z:'].find(name => !existsSync(name + '\\')); assert(drive); execFileSync('subst.exe', [drive, root], { windowsHide: true }); work = drive + '\\nested app with spaces'; }
    fixture = spawn(executable(), ['-NoProfile', '-NonInteractive', '-STA', '-File', join(work, 'ordinary form.ps1')], { windowsHide: true, shell: false, cwd: work, stdio: ['ignore', 'pipe', 'ignore'] });
    const target = await new Promise((resolveTarget, reject) => {
      let raw = ''; const timer = setTimeout(() => reject(Error('Own fixture not ready')), 15000);
      fixture.once('error', () => { clearTimeout(timer); reject(Error('Own fixture unavailable')); });
      fixture.once('exit', () => { clearTimeout(timer); reject(Error('Own fixture exited')); });
      fixture.stdout.on('data', chunk => { raw += chunk; if (raw.includes('\n')) { clearTimeout(timer); try { resolveTarget(JSON.parse(raw.trim())); } catch { reject(Error('Invalid fixture identity')); } } });
    });
    assert.equal(target.pid, fixture.pid); assert(target.window > 0);
    Object.assign(target, { sessionId: 'native-diagnostics', appId: 'fixture.Ordinary città', generation: 'own-window:1' });
    const requests = [], payloads = [], trace = [];
    const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: true, grant: 'category' }); } });
    const approval = { approvalRequired: true, approvals: gate };
    const context = { sessionId: target.sessionId, workingDir: work, stepIndex: 0, signal: new AbortController().signal };
    const state = join(root, 'state'); mkdirSync(state, { recursive: true });
    const store = createScenarioStore({ stateDir: () => state, memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead: async () => null, approval });
    if (iteration === 1) await store.save(JSON.stringify({ version: 1, name: 'ordinary', createdAt: new Date().toISOString(), params: [], steps: [{ kind: 'screen' }] }), context);
    requests.length = 0; payloads.length = 0;
    const before = await capture(target, 'identity');
    await requireApproval(approval, { sessionId: target.sessionId, tool: 'screen.elements', category: 'screen_capture', askEveryLevel: true, reason: 'Read own diagnostic fixture', preview: 'Ordinary fixture', workdir: work }, context.signal, true);
    assert.equal(await capture(target, 'identity'), before);
    const raw = await capture(target, 'capture');
    assert.equal(await capture(target, 'identity'), before);
    const result = parseScreenElementSnapshot(JSON.stringify(JSON.parse(raw).snapshot), target); assert(result);
    const registry = new ToolRegistry({ onDispatch: (name, args) => trace.push([name, args]), knownSecrets: () => [] });
    registry.register({ name: 'screen.elements', description: 'Own diagnostic fixture', readonly: true, run: async () => ({ tool: 'screen.elements', status: 'ok', summary: JSON.stringify(result), truncated: false }) });
    const dispatched = await registry.invoke('screen.elements', {}, context); trace.push(dispatched);
    assert.equal(dispatched.status, 'ok'); assert(dispatched.summary.includes('Ordinary city'));
    assert(!raw.includes('Private field')); assert(!raw.includes('API key'));
    assert.equal(requests.length, 1); assert.equal(requests[0].category, 'screen_capture'); assert.equal(requests[0].askEveryLevel, true); assert.equal(requests[0].oneShot, true);
    const storeText = readFileSync(join(state, 'scenarios/store.json'), 'utf8');
    assert(!JSON.stringify({ raw, result, requests, payloads, trace, dispatched, storeText, reports }).includes(sentinel));
    assert(!storeText.includes('Ordinary city'));
    const cancellation = new AbortController();
    const cancelled = runDiagnostic({ ...target, mode: 'capture' }, { signal: cancellation.signal });
    setTimeout(() => cancellation.abort(), 100);
    const stopped = await cancelled; reports.push({ mode: 'cancel', ...stopped.report }); assert.equal(stopped.report.reason, 'cancelled');
    assert.equal(remaining(), 0);
    await stopFixture(); if (drive) { execFileSync('subst.exe', [drive, '/d'], { windowsHide: true }); drive = undefined; }
    const row = { series: Number(series), iteration, type: 'executed', consent: 'simulated explicit answer through real gate', pathMode: ['spaces-unicode', 'junction', '8.3', 'non-C-subst'][mode], captures: 1, consents: 1, sentinelOccurrences: 0, ordinaryFieldReadable: true, helpersRemaining: 0, reports: [...reports] };
    rows.push(row); writeFileSync(output, JSON.stringify(rows, null, 2) + '\n'); console.log(JSON.stringify({ series, iteration, captures: 1, consents: 1 }));
    } catch {
      rows.push({ series: Number(series), iteration, failed: true, reports: [...reports], errorCode: 'assertion-or-helper' });
      writeFileSync(output, JSON.stringify(rows, null, 2) + '\n'); console.log(JSON.stringify({ series, iteration, failed: true }));
    } finally {
      await stopFixture(); if (drive) { execFileSync('subst.exe', [drive, '/d'], { windowsHide: true }); drive = undefined; }
    }
  }
  if (rows.some(row => row.failed)) process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
