// Explicit native proof in an owned GTK/Xvfb/D-Bus test session. No user desktop.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { ApprovalGate } from '../src/approval/approval-gate.ts';
import { approvalRequestPayload } from '../src/sidecar/approval-payload.ts';
import { createLinuxScreenControl } from '../src/tools/os/screen/screen-linux-control.ts';
import { inspectLinuxControl, invokeLinuxControl } from '../src/tools/os/screen/screen-linux-control-atspi.ts';
if (process.platform !== 'linux') throw Error('A real Linux GTK/AT-SPI session is required.');
const [output, rounds = '20'] = process.argv.slice(2); if (!output) throw Error('Provide an evidence path.');
const root = await mkdtemp(join(tmpdir(), 'Atomic controllo città ')); assert(resolve(root).startsWith(resolve(tmpdir()) + sep));
const sentinel = 'InertGtkPasswordSentinel71';
const gtk = String.raw`import gi,sys,json
gi.require_version("Gtk","3.0")
from gi.repository import Gtk,GLib
counter=0; revision=0; window=None
def report(): print(json.dumps({"counter":counter,"revision":revision}),flush=True)
def clicked(*args):
    global counter
    counter+=1; report()
def replace():
    global window,revision
    if window: window.destroy()
    window=Gtk.Window(title="Own ordinary GTK fixture"); window.set_default_size(360,180)
    box=Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=8)
    button=Gtk.Button(label="Incrementa città"); button.connect("clicked",clicked); box.pack_start(button,True,True,0)
    password=Gtk.Entry(); password.set_visibility(False); password.set_text("InertGtkPasswordSentinel71"); password.get_accessible().set_name("Private field"); box.pack_start(password,True,True,0)
    window.add(box); window.show_all(); revision+=1; GLib.idle_add(lambda:(report(),False)[1])
def command(*args):
    line=sys.stdin.readline()
    if line.strip()=="replace": replace()
    return True
replace(); GLib.io_add_watch(sys.stdin,GLib.IO_IN,command); Gtk.main()
`;
const app = spawn('/usr/bin/python3', ['-I', '-c', gtk], { cwd: root, env: { ...process.env, NO_AT_BRIDGE: '0' }, stdio: ['pipe', 'pipe', 'ignore'] });
let state = { counter: 0, revision: 0 }, pending = '';
app.stdout.on('data', chunk => { pending += chunk; while (pending.includes('\n')) { const i = pending.indexOf('\n'); state = JSON.parse(pending.slice(0, i)); pending = pending.slice(i + 1); } });
const wait = async predicate => { const deadline = performance.now() + 5000; while (!predicate()) { if (performance.now() > deadline) throw Error('Own GTK state deadline'); await new Promise(resolve => setTimeout(resolve, 20)); } };
const target = { sessionId: 'native-control', appId: 'fixture.editor', generation: 'window:1', pid: app.pid, window: 0 };
const selector = { path: [0, 0], role: 'push button', name: 'Incrementa città' };
const context = { sessionId: target.sessionId, workingDir: root, stepIndex: 0, signal: new AbortController().signal };
const results = [], allSinks = [];
const requests = [], payloads = [];
let decision = 'allow', abort, replacement;
const gate = new ApprovalGate({ level: 5, emit: request => {
  requests.push(request); payloads.push(approvalRequestPayload(request, gate));
  if (decision === 'cancel') { abort.abort(); return; }
  if (decision === 'replace') { replacement = (async () => { const before = state.revision; app.stdin.write('replace\n'); await wait(() => state.revision > before); await new Promise(resolve => setTimeout(resolve, 100)); gate.resolve({ approvalId: request.approvalId, approved: true }); })(); return; }
  gate.resolve({ approvalId: request.approvalId, approved: decision !== 'deny', grant: 'category' });
} });
gate.setRiskReviewer({ enabled: () => true, review: async () => ({ risk: 'low', reason: 'Inert fixture' }) });
const control = createLinuxScreenControl({ enabled: true, target: () => target, approval: { approvalRequired: true, approvals: gate } });
try {
  await wait(() => state.revision === 1);
  // Bounded readiness is a test setup probe, not an automatic action retry.
  let ready = false; const deadline = performance.now() + 5000;
  while (!ready && performance.now() < deadline) { try { await inspectLinuxControl(target, selector.path, context.signal); ready = true; } catch { await new Promise(resolve => setTimeout(resolve, 50)); } }
  assert(ready);
  const store = join(root, 'inert-store.json'); await writeFile(store, '{"version":1,"steps":[{"kind":"screen"}]}'); const originalStore = await readFile(store, 'utf8');
  for (let iteration = 1; iteration <= Number(rounds); iteration++) {
    requests.length = 0; payloads.length = 0; const before = state.counter;
    decision = 'allow'; gate.clearSessionGrants(target.sessionId); const result = await control.click(selector, context);
    assert.equal(result.completion, 'completed'); await wait(() => state.counter === before + 1);
    assert.equal(requests.length, 1); assert.equal(requests[0].category, 'screen_control'); assert.equal(requests[0].askEveryLevel, true); assert.equal(requests[0].oneShot, true);
    decision = 'deny'; gate.clearSessionGrants(target.sessionId); await assert.rejects(control.click(selector, context));
    decision = 'allow'; await assert.rejects(control.click(selector, context));
    decision = 'cancel'; gate.clearSessionGrants(target.sessionId); abort = new AbortController(); await assert.rejects(control.click(selector, { ...context, signal: abort.signal }));
    decision = 'replace'; gate.clearSessionGrants(target.sessionId); await assert.rejects(control.click(selector, context)); await replacement;
    decision = 'allow'; gate.clearSessionGrants(target.sessionId);
    await assert.rejects(control.click({ path: [0, 1], role: 'push button', name: 'Private field' }, context));
    const fresh = await inspectLinuxControl(target, selector.path, context.signal);
    await assert.rejects(invokeLinuxControl(target, selector.path, { ...fresh, elementKey: '/stale/element' }, context.signal));
    await assert.rejects(invokeLinuxControl(target, selector.path, { ...fresh, processKey: '0'.repeat(64) }, context.signal));
    await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(state.counter, before + 1);
    assert.equal(await readFile(store, 'utf8'), originalStore);
    const sinks = { requests, payloads, result, store: originalStore }; assert(!JSON.stringify(sinks).includes(sentinel)); allSinks.push(sinks);
    results.push({ iteration, type: 'executed', fixture: 'own GTK3/Xvfb/AT-SPI', approvals: 'simulated explicit decisions through real gate', increments: 1, successfulClickConsents: 1, denyUnchanged: true, cancelUnchanged: true, windowChangedUnchanged: true, passwordRefused: true, sentinelOccurrences: 0 });
    await writeFile(output, JSON.stringify(results, null, 2) + '\n'); console.log(JSON.stringify(results.at(-1)));
  }
  assert(!JSON.stringify(allSinks).includes(sentinel));
} finally {
  if (app.exitCode === null && app.signalCode === null) { const exited = once(app, 'exit'); app.kill('SIGTERM'); await exited; }
  app.stdin.destroy(); app.stdout.destroy(); await rm(root, { recursive: true, force: true });
}
