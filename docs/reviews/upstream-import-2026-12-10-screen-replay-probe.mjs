// Own GTK3 window under Xvfb/D-Bus. Run: dbus-run-session -- xvfb-run -a node --import tsx docs/reviews/upstream-import-2026-12-10-screen-replay-probe.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate } from "../../src/approval/approval-gate.js";
import { approvalRequestPayload } from "../../src/sidecar/approval-payload.js";
import { createScenarioStore } from "../../src/tools/browser/scenario-store.js";
import { createScenarioReplay } from "../../src/tools/browser/scenario-replay.js";
import { PlaywrightBackend } from "../../src/tools/browser/playwright-backend.js";
import { captureLinuxAtspi } from "../../src/tools/os/screen/screen-linux-atspi.js";

assert.equal(process.platform, "linux", "This probe requires Linux, GTK3, AT-SPI, Xvfb and a session D-Bus");
const sentinel = "InertNight15GtkCredential8m";
process.env.OPENAI_API_KEY = sentinel;
const root = await mkdtemp(join(tmpdir(), "night15 GTK replay città "));
const gtk = spawn("/usr/bin/python3", ["-I", "-u", "-c", `
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk, GLib
GLib.set_prgname("atomic-night15-fixture")
w=Gtk.Window(title="Own ordinary GTK project")
b=Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
b.pack_start(Gtk.Label(label="Ordinary city"),True,True,0)
e=Gtk.Entry(); e.set_text("Rome"); e.get_accessible().set_name("Ordinary city"); b.pack_start(e,True,True,0)
s=Gtk.Entry(); s.set_text("${sentinel}"); s.get_accessible().set_name("${sentinel}"); b.pack_start(s,True,True,0)
p=Gtk.Entry(); p.set_visibility(False); p.set_text("inert-password-value"); p.get_accessible().set_name("Password"); b.pack_start(p,True,True,0)
w.add(b); w.set_default_size(420,220); w.show_all()
print("READY",flush=True)
Gtk.main()
`], { env: { ...process.env, NO_AT_BRIDGE: "0" }, stdio: ["ignore", "pipe", "pipe"] });
const exit = once(gtk, "exit");
const requests = [], payloads = [], trace = [];
const backend = new PlaywrightBackend({ userDataDir: join(root, "browser"), headless: true });
try {
  await Promise.race([once(gtk.stdout, "data"), exit.then(() => { throw Error("GTK exited before readiness"); }), new Promise((_, reject) => { setTimeout(() => reject(Error("GTK readiness timeout")), 10000).unref(); })]);
  const target = { sessionId: "fixture", appId: "fixture.editor", generation: "window:1", pid: gtk.pid, window: 0 };
  const controller = new AbortController();
  const ctx = { sessionId: "fixture", workingDir: root, stepIndex: 0, signal: controller.signal };
  let ready = false;
  for (let i = 0; i < 40 && !ready; i++) {
    try { ready = (await captureLinuxAtspi(target, controller.signal)).includes("Ordinary city"); } catch {}
    if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(ready, "Own GTK window must appear on the accessibility bus");
  const gate = new ApprovalGate({ level: 5, emit: request => {
    requests.push(request); payloads.push(approvalRequestPayload(request, gate));
    gate.resolve({ approvalId: request.approvalId, approved: true, grant: "category" });
  } });
  const dangerous = { approvals: gate, approvalRequired: true };
  const store = createScenarioStore({ stateDir: () => root, memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead: async () => null, approval: dangerous });
  await store.save(JSON.stringify({ version: 1, name: "ordinary", createdAt: "2026-12-10T10:00:00.000Z", params: [], steps: [{ kind: "screen" }, { kind: "screen" }] }), ctx);
  await store.trust("ordinary", ctx); requests.length = 0; payloads.length = 0;
  const result = await createScenarioReplay({ store, backend, dangerous, policy: { blockedDomains: [], allowedDomains: [] }, checkRead: async () => null,
    dispatchGuard: (name, args) => { trace.push([name, args]); return null; }, onDispatch: (name, args) => trace.push([name, args]), onUntrustedOutput: value => trace.push(value), requestParameter: async () => null,
    screenLinux: { enabled: true, target: () => target } }).run("ordinary", ctx);
  assert.equal(result.completed, 2); assert(result.text.includes("Ordinary city")); assert(result.text.includes("Rome"));
  assert.equal(requests.length, 2); for (const request of requests) { assert.equal(request.category, "screen_capture"); assert.equal(request.askEveryLevel, true); assert.equal(request.oneShot, true); }
  const disk = await readFile(join(root, "scenarios/store.json"), "utf8");
  const exposed = JSON.stringify({ result, requests, payloads, trace, gate, disk });
  assert(!exposed.includes(sentinel)); assert(!exposed.includes("inert-password-value")); assert(!disk.includes("Ordinary city"));
  console.log(JSON.stringify({ type: "executed", desktop: "own GTK3/Xvfb/AT-SPI", approvals: "simulated explicit decisions", completed: result.completed, screenApprovals: requests.length, sentinelOccurrences: 0, durableSnapshots: 0, passed: 1 }));
} finally {
  await backend.shutdown(); gtk.kill("SIGTERM"); await exit; await rm(root, { recursive: true, force: true });
}
