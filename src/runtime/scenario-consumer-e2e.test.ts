/** Executed only by explicit opt-in: disposable project/server and agent-owned Chromium. */
import { isBuiltin } from "node:module";
import { birthMs, cimRows, nativeRows, residualRows, type ProcessIdentity } from "./scenario-inventory.fixture.js";
import { windowsProcess } from "../native/windows-process.js";
import { expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import { cpus, freemem, totalmem, tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentRuntime } from "./bootstrap.js";
import { getConfig, resetConfigCache, USER_CONFIG_DEFAULTS } from "../config/index.js";
import { PlaywrightBackend } from "../tools/browser/playwright-backend.js";
import { approvalRequestPayload } from "../sidecar/approval-payload.js";
const enabled = process.env.ATOMIC_AGENT_SCENARIO_REPLAY_E2E === "1";
const source = process.platform !== "win32" ? "ps" : isBuiltin("node:ffi") ? "native" : "cim";
function processRows(): ProcessIdentity[] {
  if (source === "native") return nativeRows();
  if (source === "cim") return cimRows();
  return execFileSync("ps", ["-eo", "pid=,ppid=,lstart="], { encoding: "utf8" }).trim().split("\n").map(line => { const [pid, parent, ...birth] = line.trim().split(/\s+/); return { pid: Number(pid), parent: Number(parent), birth: birth.join(" ") }; });
}
function processTree(root: number, checkBirth = false): ProcessIdentity[] {
  const rows = processRows();
  // On Windows a stale parent PID may now belong to this fresh browser.
  // Never count an older, unrelated process as its descendant.
  const born = new Map<number, number>();
  if (checkBirth) for (const row of rows) {
    const ms = birthMs(row.birth);
    if (ms !== undefined) born.set(row.pid, ms);
  }
  if (source !== "ps" && !rows.some(row => row.pid === root)) throw Error("Browser missing in inventory");
  const owned = new Set([root]); let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) if (owned.has(row.parent) && !owned.has(row.pid)) {
      if (checkBirth && (!born.has(row.pid) || !born.has(row.parent))) throw Error("Missing browser process birth");
      if (checkBirth && born.get(row.pid)! < born.get(row.parent)!) continue;
      owned.add(row.pid);
      changed = true;
    }
  }
  return rows.filter(row => owned.has(row.pid));
}
function allFiles(path: string): string[] { return readdirSync(path, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? allFiles(join(path, entry.name)) : entry.isFile() ? [join(path, entry.name)] : []); }
it.runIf(enabled)("real runtime save/trust/replay, positive HTTP control, no secret sinks or residual owned processes", async () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario consumer città "))), state = join(root, "state"), project = join(root, "Project with spaces città", "subproject");
  mkdirSync(state); mkdirSync(project, { recursive: true });
  let hits = 0, spyHits = 0;
  const spy = createServer((_req, res) => { spyHits++; res.end("positive control"); });
  const server = createServer((_req, res) => { hits++; res.setHeader("Content-Type", "text/html"); res.end('<label>City<input></label><button onclick="document.querySelector(\'p\').textContent=\'Completed\'">Continue</button><p>Ordinary project</p>'); });
  await new Promise<void>(resolve => spy.listen(0, "127.0.0.1", resolve)); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`, spyUrl = `http://localhost:${(spy.address() as { port: number }).port}/`;
  const sentinel = "InertScenarioE2ESentinel987654", sinks: unknown[] = [];
  const config = structuredClone(USER_CONFIG_DEFAULTS); config.browser.scenarios.enabled = true; config.browser.headless = true; config.browser.allowedDomains = ["127.0.0.1"]; config.browser.blockedDomains = ["localhost"]; config.agent.nameSessions = false; config.tracing.trace.enabled = true;
  writeFileSync(join(state, "config.json"), JSON.stringify(config));
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", state); vi.stubEnv("ATOMIC_AGENT_GRAMMARS_DIR", join(process.cwd(), "grammars")); resetConfigCache();
  const backend = new PlaywrightBackend({ userDataDir: join(root, "agent-browser"), channel: "chrome", headless: true, noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", launchTimeoutMs: 15000 });
  let runtime: Awaited<ReturnType<typeof createAgentRuntime>> | undefined, owned: ProcessIdentity[] = [];
  try {
    runtime = await createAgentRuntime({ workingDir: project, approvalLevel: 1, overrides: { browserBackend: backend, skipLlamaHealthCheck: true, llamaComplete: async () => { throw Error("No inference in human replay"); } }, handlers: { onAgentEvent: event => sinks.push(event), logSinks: [record => { sinks.push(record); }], traceSinks: [event => { sinks.push(event); }], onApprovalRequest: request => { sinks.push(approvalRequestPayload(request, runtime!.approvals)); runtime!.approvals.resolve({ approvalId: request.approvalId, approved: true }); } } });
    const active = runtime, session = active.createSession({ persist: false }), signal = new AbortController().signal;
    const ui = { present: (text: string) => sinks.push(text), requestParameter: async () => sentinel };
    writeFileSync(join(project, "flow città.json"), JSON.stringify({ version: 1, name: "ordinary", createdAt: "2026-12-13T00:00:00.000Z", params: [{ name: "city", secret: true }], steps: [{ kind: "navigate", url }, { kind: "click", target: { role: "button", name: "Continue" } }, { kind: "type", target: { role: "textbox", name: "City" }, param: "city" }] }));
    const command = (text: string) => active.runScenario!(session, text, ui, signal);
    expect((await command('save "flow città.json"')).ok).toBe(true); expect((await command("list")).text).toContain("not trusted");
    expect((await command("trust ordinary")).ok).toBe(true); expect((await command("list")).text).toContain("trusted in this session");
    expect(active.sessionStore.load(session.id)).toBeNull();
    const result = await command("replay ordinary"); expect(result.ok, result.text).toBe(true); expect(result.text).toContain("3 steps completed"); expect(result.text).toContain("Completed"); expect(hits).toBeGreaterThan(0);
    const pid = (backend as unknown as { spawnedProc: { pid: number } | null }).spawnedProc?.pid; expect(pid).toBeDefined(); owned = processTree(pid!);
    writeFileSync(join(project, "blocked.json"), JSON.stringify({ version: 1, name: "blocked", createdAt: "2026-12-13T00:00:00.000Z", params: [], steps: [{ kind: "navigate", url: spyUrl }] }));
    expect((await command("save blocked.json")).ok).toBe(true); expect((await command("trust blocked")).ok).toBe(true);
    expect((await command("replay blocked")).ok).toBe(false); expect(spyHits).toBe(0);
    await fetch(spyUrl); expect(spyHits).toBe(1);
    expect(JSON.stringify({ sinks, result, session: active.sessionStore.load(session.id) })).not.toContain(sentinel);
    for (const file of allFiles(state)) expect(readFileSync(file).includes(Buffer.from(sentinel)), file).toBe(false);
    expect(active.toolRegistry.list().some(tool => tool.name.startsWith("scenario."))).toBe(false);
    expect(getConfig().browser.scenarios?.enabled).toBe(true);
    expect(active.sessionStore.load(session.id)).toBeNull();
    // A real deletion cannot turn a former deferred birth into a fresh owner.
    active.sessionStore.save(session);
    expect(active.sessionStore.canAcceptSessionBirth(session)).toBe(false);
    expect(JSON.stringify(active.sessionStore.load(session.id))).not.toContain(sentinel);
    for (const file of allFiles(state)) expect(readFileSync(file).includes(Buffer.from(sentinel)), file).toBe(false);
    active.sessionStore.delete(session.id);
    await expect(command("list")).rejects.toThrow(/session/i);
    expect(active.sessionStore.load(session.id)).toBeNull();
  } finally {
    await runtime?.shutdown(); await backend.shutdown();
    server.closeAllConnections(); spy.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await new Promise<void>(resolve => spy.close(() => resolve()));
    vi.unstubAllEnvs(); resetConfigCache();
    // Let the owned OS process handles settle; no personal browser is inspected or killed.
    await new Promise(resolve => setTimeout(resolve, 100));
    // On Windows kill(pid, 0) also succeeds for an exited process whose handle
    // is still open. A fresh OS process inventory measures live processes.
    const live = new Map(processRows().map(row => [row.pid, row.birth])), residual = owned.filter(row => live.get(row.pid) === row.birth);
    const reusedPids = owned.filter(row => live.has(row.pid) && live.get(row.pid) !== row.birth).length;
    console.info("SCENARIO_E2E " + JSON.stringify({ pageHttp: hits, blockedSpyHttp: spyHits - 1, positiveSpyHttp: spyHits, ownedProcesses: owned.length, residualProcesses: residual.length, reusedPids }));
    try { expect(residual).toEqual([]); } finally { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  }
}, 30000);

const formFields: Record<string, { option?: string; input?: string; textarea?: boolean; text?: string; expected: string }> = {
  "value-group": { option: '<optgroup label="A"><option value="it"> Italia </option></optgroup>', expected: "Italia" },
  "value-label": { option: '<option label=" X ">ignored</option>', expected: " X " },
  "value-lines": { textarea: true, expected: "uno\ndue" },
  "value-email": { input: "email", text: " a@example.test ", expected: "a@example.test" },
  "value-tel": { input: "tel", expected: "+39 123" },
  "value-url": { input: "url", expected: "https://example.test/" },
  "value-search": { input: "search", expected: "abc" },
};

for (const mode of ["true", "false", "iframe", "duplicate", "cross", "oopif", "oopif-duplicate", "text-visible", "text-input", "text-cross", "text-div", "text-sr", "text-button",
  "text-panel", "text-polygon", "text-shell", "text-shell-scrolled", "text-shell-outside", "text-triangle",
  "text-calc", "text-inline", "text-fixed", "value-ok", "value-rewrite", "value-cross", "value-password", "value-private",
  "value-number", "value-template", "value-delayed", ...Object.keys(formFields)]) {
  const form = formFields[mode];
  const valueStep = mode.startsWith("value-");
  const numeric = mode === "value-number", template = mode === "value-template", delayed = mode === "value-delayed";
  const typed = !!form?.input || numeric || mode === "value-ok" || mode === "value-rewrite";
  const sentinel = "FieldPrivateSentinel55317";
  const textStep = mode.startsWith("text-");
  const isolated = mode === "value-cross" || mode.startsWith("oopif") || mode === "text-cross" || mode === "text-button";
  const duplicate = mode === "value-cross" || mode === "duplicate" || mode === "cross" || mode === "oopif-duplicate" || mode === "text-cross" || mode === "text-button";
  const iframe = isolated || mode === "iframe" || duplicate, positive = !duplicate && (!valueStep || form !== undefined || mode === "value-ok" || numeric || template || delayed) &&
    !["false", "text-input", "text-sr", "text-panel", "text-shell-outside", "text-triangle"].includes(mode);
  it.runIf(enabled).each(Array.from({ length: 20 }, (_, i) => i + 1))("live check " + mode + " round %i", async round => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario check ")));
    const state = join(root, "state"), project = join(root, "project space", "subproject");
    mkdirSync(state); mkdirSync(project, { recursive: true });
    let requests = 0, afterClick = -1, clicks = 0, pageClicks = 0, closed = false;
    const box = valueStep ? '<input type="password" aria-label="Quantit&agrave;" value="' + sentinel + '">' : mode === "text-button" ? "<button>Ordine salvato</button>" : textStep ? "<p>Ordine salvato</p>" : '<label><input type="checkbox">Salvato</label>';
    const other = createServer((_req, res) => { requests++; res.setHeader("Content-Type", "text/html"); res.end(duplicate ? box : "<button>Widget</button>"); });
    let widget = "/widget", oopif: boolean | undefined;
    if (isolated || mode === "cross") {
      await new Promise<void>(resolve => other.listen(0, "127.0.0.1", resolve));
      widget = "http://127.0.0.1:" + (other.address() as { port: number }).port + widget;
    }
    let firstTitle: string | undefined;
    const server = createServer((_req, res) => {
      requests++;
      res.setHeader("Content-Type", "text/html");
      if (iframe && _req.url === "/widget") { res.end(duplicate ? box : "<button>Widget</button>"); return; }
      if (valueStep) {
        const event = "console.log('fixture-click');document.title=Number(document.title)+1;";
        const update = form?.textarea ? "document.querySelector('textarea').value='uno\\r\\ndue'" :
          template || form?.option ? "document.querySelector('select').selectedIndex=1" :
          delayed ? "setTimeout(()=>document.body.append(document.querySelector('template').content.cloneNode(true)),800)" : "";
        const field = form?.option ? '<select aria-label="Quantit&agrave;"><option>---</option>' + form.option + '</select>' :
          form?.textarea ? '<textarea aria-label="Quantit&agrave;"></textarea>' :
          form?.input ? '<input type="' + form.input + '" aria-label="Quantit&agrave;" oninput="' + event + '">' :
          numeric ? '<input type="number" step="0.01" aria-label="Quantit&agrave;" oninput="' + event + '">' :
          template ? '<select aria-label="Quantit&agrave;"><option>---</option><option value="it">\n    Italia\n  </option></select>' :
          delayed ? '<template><form><input aria-label="Quantit&agrave;" value="3"></form></template>' :
          mode === "value-password" ? box : '<input aria-label="Quantit&agrave;" value="' +
          (typed ? "" : sentinel) + '" oninput="' + event + (mode === "value-rewrite" ? "this.value=4" : "") + '">';
        res.end('<link rel="icon" href="data:,"><title>0</title><button onclick="' + event + update + '">Save</button>' +
          field + '<input aria-label="Other" value="' + sentinel + '">' + (iframe ? '<iframe src="' + widget + '"></iframe>' : ""));
        return;
      }
      if (textStep) {
        const shell = mode.startsWith("text-shell");
        const output = mode === "text-panel" ? '<div style="height:0;overflow:hidden"><div id="result"></div></div>'
          : mode === "text-polygon" ? '<section style="clip-path:polygon(0 0,100% 0,95% 100%,0 100%)"><p id="result"></p></section>'
          : mode === "text-calc" ? '<section style="height:120px;clip-path:polygon(0 0,100% 0,100% calc(100% - 40px),0 100%)"><p id="result"></p></section>'
          : mode === "text-inline" ? '<span id="result" style="overflow:hidden"></span>'
          : mode === "text-fixed" ? '<header style="height:60px"></header><main style="height:100px;overflow:auto">' +
            '<div id="result" style="position:fixed;left:20px;top:40px"></div><div style="height:600px"></div></main>'
          : mode === "text-triangle" ? '<section style="width:400px;height:200px;position:relative;clip-path:polygon(0 0,100% 0,0 100%)"><div id="result" style="position:absolute;left:260px;top:150px"></div></section>'
          : shell ? '<style>html,body{height:100%;margin:0;overflow:hidden}</style><section style="height:80px;overflow:auto;border:4px solid;padding:5px">' +
            '<div id="result" style="margin-top:' + (mode === "text-shell" ? 0 : 300) + 'px"></div><div style="height:600px"></div></section>'
          : mode === "text-sr"
          ? '<span class="sr-only" style="position:absolute;width:1px;height:1px;clip:rect(0,0,0,0)"></span>'
          : mode === "text-div" || mode === "text-button" ? "<div></div>" : "<p></p>";
        const update = mode === "text-input" ? "document.querySelector('input').value" :
          "(document.getElementById('result') || document.querySelector('input').nextElementSibling).textContent";
        const scroll = mode === "text-shell-scrolled" ? ";document.querySelector('section').scrollTop=300" : "";
        res.end('<link rel="icon" href="data:,"><title>0</title><button onclick="console.log(\'fixture-click\');document.title=Number(document.title)+1;' +
          update + '=\'Ordine salvato\'' + scroll + '">Save</button><input>' + output + '<p>PAGE_SENTINEL_381277</p>' +
          (iframe ? '<iframe src="' + widget + '"></iframe>' : ""));
        return;
      }
      res.end('<link rel="icon" href="data:,"><title>0</title><button onclick="console.log(\'fixture-click\');document.title=Number(document.title)+1;document.querySelector(\'input\').checked='
        + (positive && !iframe) + '">Save</button><label><input type="checkbox"' + (iframe ? " checked" : "") +
        '>Salvato</label>' + (iframe ? '<iframe src="' + widget + '"></iframe>' : ""));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const url = (isolated ? "http://localhost:" : "http://127.0.0.1:") + (server.address() as { port: number }).port + "/";
    const config = structuredClone(USER_CONFIG_DEFAULTS);
    config.browser.scenarios.enabled = true; config.browser.headless = true; config.browser.allowedDomains = isolated ? ["localhost", "127.0.0.1"] : ["127.0.0.1"];
    config.agent.nameSessions = false; config.tracing.trace.enabled = true;
    writeFileSync(join(state, "config.json"), JSON.stringify(config));
    vi.stubEnv("ATOMIC_AGENT_STATE_DIR", state); vi.stubEnv("ATOMIC_AGENT_GRAMMARS_DIR", join(process.cwd(), "grammars")); resetConfigCache();
    const backend = new PlaywrightBackend({ userDataDir: join(root, "agent-browser"), channel: "chrome", headless: true,
      executablePath: process.env.ATOMIC_AGENT_TEST_CHROME_PATH, noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", launchTimeoutMs: 15000 });
    const valueStates: string[] = [];
    let lookups = 0;
    const create = backend.createScenarioReplaySession.bind(backend);
    vi.spyOn(backend, "createScenarioReplaySession").mockImplementation(async signal => {
      timing?.mark("startBrowser");
      const session = await create(signal);
      timing?.mark("sessionReady");
      const { context } = session as unknown as { context: import("playwright-core").BrowserContext };
      timing?.watch(context);
      if (timing && valueStep) {
        const lookup = session.scenarioValueState.bind(session);
        vi.spyOn(session, "scenarioValueState").mockImplementation(async (...args) => {
          lookups++;
          const state = await lookup(...args);
          valueStates.push(state ?? "unavailable");
          return state;
        });
      }
      if (timing) {
        const navigate = session.navigate.bind(session);
        vi.spyOn(session, "navigate").mockImplementation(async input => {
          timing.mark("navigate");
          const result = await navigate(input);
          timing.mark("navigated");
          return result;
        });
      }
      context.on("console", message => { if (message.text() === "fixture-click") pageClicks++; });
      let firstRead = false;
      const click = session.click.bind(session), snapshot = session.snapshot.bind(session), shutdown = session.shutdown.bind(session);
      if (typed) {
        const type = session.type.bind(session);
        vi.spyOn(session, "type").mockImplementation(async input => {
          timing?.mark("action");
          clicks++;
          const result = await type(input);
          timing?.mark("acted");
          afterClick = requests;
          firstTitle = await context.pages()[0]!.title();
          return result;
        });
      }
      vi.spyOn(session, "click").mockImplementation(async input => {
        timing?.mark("action");
        clicks++;
        const result = await click(input);
        timing?.mark("acted");
        if (isolated || duplicate) {
          const page = context.pages()[0]!;
          expect(page.frames()).toHaveLength(2);
          const probe = await context.newCDPSession(page);
          try {
            const { targetInfos } = await probe.send("Target.getTargets");
            oopif = targetInfos.some(t => t.type === "iframe" && t.url === new URL(widget, url).href);
          } finally { await probe.detach(); }
        }
        afterClick = requests;
        if (textStep || valueStep) firstTitle = await context.pages()[0]!.title();
        return result;
      });
      vi.spyOn(session, "snapshot").mockImplementation(async opts => {
        if (clicks && !firstRead) { timing?.mark("verify"); firstRead = true; }
        const snap = await snapshot(opts);
        // A poll interrupted by context shutdown can no longer read the title.
        // Capture the first post-click title and count page events throughout.
        if (clicks) firstTitle ??= snap.title;
        return snap;
      });
      vi.spyOn(session, "shutdown").mockImplementation(async () => {
        timing?.mark("contextClosing");
        await shutdown();
        timing?.mark("contextClosed");
        closed = true;
      });
      return session;
    });
    let runtime: Awaited<ReturnType<typeof createAgentRuntime>> | undefined, owned: ProcessIdentity[] = [];
    const sinks: unknown[] = [];
    const start = performance.now();
    const timing = replayTiming(start);
    try {
      runtime = await createAgentRuntime({ workingDir: project, approvalLevel: 1, overrides: { browserBackend: backend, skipLlamaHealthCheck: true, llamaComplete: async () => { throw Error("No inference in human replay"); } }, handlers: { onAgentEvent: event => sinks.push(event), logSinks: [record => { sinks.push(record); }], traceSinks: [event => { sinks.push(event); }], onApprovalRequest: request => { sinks.push(approvalRequestPayload(request, runtime!.approvals)); runtime!.approvals.resolve({ approvalId: request.approvalId, approved: true }); } } });
      const active = runtime, session = active.createSession({ persist: false }), signal = new AbortController().signal;
      const ui = { present: (text: string) => sinks.push(text), requestParameter: async () => null };
      const target = { role: numeric ? "spinbutton" : template || form?.option ? "combobox" : form?.input === "search" ? "searchbox" : "textbox", name: "Quantità" };
      const expected = numeric ? "19.99" : template ? "Italia" : form?.expected ?? "3";
      const steps = [{ kind: "navigate", url }, typed ? { kind: "type", target, text: form?.text ?? expected } : { kind: "click", target: { role: "button", name: "Save" } },
        valueStep ? { kind: "value", target, value: expected, ...(delayed ? {} : { timeoutMs: 1000 }) } :
        textStep ? { kind: "text", text: "Ordine salvato", timeoutMs: 1000 } :
        { kind: "check", target: { role: "checkbox", name: "Salvato" }, state: iframe ? "unchecked" : "checked", timeoutMs: 1000 }];
      writeFileSync(join(project, "test.json"), JSON.stringify({ version: 1, name: "ordinary", createdAt: "2026-12-15T00:00:00.000Z", params: [], steps }));
      const command = (text: string) => active.runScenario!(session, text, ui, signal);
      expect((await command("save test.json")).ok).toBe(true);
      expect((await command("trust ordinary")).ok).toBe(true);
      const result = await command("replay ordinary");
      if (timing && valueStep) {
        // Only fixed categories leave the replay. On main a completed
        // present lookup can still produce the difference message.
        const verdict = result.ok ? "passed" :
          result.text.startsWith("passo 3: valore del campo diverso da quello atteso") ? "different" :
          result.text.startsWith("passo 3: non verificabile") ? "unknown" : "other";
        console.info("CHECK_VALUE " + JSON.stringify({ mode, round, lookups, valueStates, ok: result.ok, verdict }));
      }
      if (isolated || duplicate) console.info("FRAME_RESULT", mode, round, { oopif, ok: result.ok });
      if (isolated) expect(oopif).toBe(true);
      if (valueStep) {
        expect(result.text).toBe("passo 3: " + (positive ? "verifica superata" : duplicate ? "ambiguo" :
          mode === "value-password" ? "campo non verificabile" : "valore del campo diverso da quello atteso") +
          (positive ? "" : ". Attenzione, un'azione potrebbe essere già stata completata in parte."));
        expect(JSON.stringify([result, sinks, session, active.sessionStore.load(session.id)])).not.toContain(sentinel);
        for (const file of allFiles(state)) expect(readFileSync(file).includes(Buffer.from(sentinel)), file).toBe(false);
      } else if (textStep) {
        expect(result.text).toContain("passo 3: " + (positive ? "verifica superata" :
          duplicate ? "testo ambiguo o presente in un frame" : "testo atteso non trovato"));
        expect(result.text).not.toContain("Ordine salvato");
        expect(JSON.stringify([result, sinks])).not.toContain("PAGE_SENTINEL_381277");
        for (const file of allFiles(state)) expect(readFileSync(file).includes(Buffer.from("PAGE_SENTINEL_381277")), file).toBe(false);
      } else if (duplicate) {
        expect(result.text).toContain("mancante o ambiguo");
      } else expect(result.text).toContain(positive ? "passo 3: verifica superata" : "passo 3: verifica fallita (atteso checked)");
      expect(result.ok).toBe(positive); expect(closed).toBe(true);
      expect(clicks).toBe(1); expect(pageClicks).toBe(1); expect(firstTitle).toBe("1");
      if (iframe) expect(afterClick).toBe(2);
      expect(afterClick).toBeGreaterThan(0); expect(requests - afterClick).toBe(0);
      expect(active.sessionStore.load(session.id)).toBeNull();
      for (const file of allFiles(state)) expect(readFileSync(file).includes(Buffer.from("passo 3:")), file).toBe(false);
      expect(JSON.stringify(sinks)).not.toContain("passo 3:");
      const proc = (backend as unknown as { spawnedProc: import("node:child_process").ChildProcess }).spawnedProc;
      const pid = proc.pid!;
      if (timing) proc.once("exit", () => console.info("CHECK_EXIT " + JSON.stringify({
        source, mode, round, elapsed: performance.now() - start,
      })));
      timing?.mark("inventoryStart");
      owned = processTree(pid, valueStep && process.platform === "win32");
      timing?.mark("inventoryEnd");
      if (timing) await timing.identify(pid, owned);
      expect(owned.length).toBeGreaterThan(0);
      if (valueStep) {
        expect(owned.some(row => row.pid === pid)).toBe(true);
        expect(owned.every(row => row.birth)).toBe(true);
      }
    } finally {
      const track = observeMac(backend, mode, round);
      await runtime?.shutdown(); await backend.shutdown(); track?.();
      timing?.mark("shutdown"); vi.unstubAllEnvs(); resetConfigCache();
      if (other.listening) { other.closeAllConnections(); await new Promise<void>(resolve => other.close(() => resolve())); }
      server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
      await new Promise(resolve => setTimeout(resolve, 100));
      timing?.mark("finalStart");
      let residual: ProcessIdentity[] | undefined;
      try {
        const rows = processRows();
        timing?.mark("finalEnd");
        residual = residualRows(owned, rows);
      } finally {
        // A locked profile can outlast Vitest. Preserve the verdict and
        // observer evidence even if removing the fixture is still pending.
        await Promise.all([
          timing?.report(mode, round, owned, owned.length ? residual?.length : undefined),
          rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
        ]);
      }
      console.info("CHECK_METRIC " + JSON.stringify({ source, mode, typed, owned: owned.length, iframe, positive, round, requests, clicks, pageClicks, extra: requests - afterClick, closed, residual: owned.length ? residual.length : null, ms: performance.now() - start }));
      expect(residual).toEqual([]);
    }
  }, 30000);
}

it.runIf(enabled).each(Array.from({ length: 20 }, (_, i) => i + 1))("live typed parameters round %i", async round => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario typed città ")));
  const state = join(root, "state"), project = join(root, "project space", "nested");
  mkdirSync(state); mkdirSync(project, { recursive: true });
  const config = structuredClone(USER_CONFIG_DEFAULTS);
  config.browser.scenarios.enabled = true;
  config.browser.headless = true;
  config.browser.allowedDomains = ["127.0.0.1"];
  config.agent.nameSessions = false;
  config.tracing.trace.enabled = true;
  writeFileSync(join(state, "config.json"), JSON.stringify(config));
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", state);
  vi.stubEnv("ATOMIC_AGENT_GRAMMARS_DIR", join(process.cwd(), "grammars"));
  resetConfigCache();
  let hits = 0;
  const server = createServer((_req, res) => {
    hits++;
    res.setHeader("Content-Type", "text/html");
    res.end('<link rel="icon" href="data:,"><label>Quantity<input></label><label>Unit<input></label>');
  });
  const backend = new PlaywrightBackend({ userDataDir: join(root, "agent-browser"), channel: "chrome", headless: true,
    executablePath: process.env.ATOMIC_AGENT_TEST_CHROME_PATH, noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", launchTimeoutMs: 15000 });
  const create = backend.createScenarioReplaySession.bind(backend);
  const fields: string[] = [];
  const sessions = vi.spyOn(backend, "createScenarioReplaySession").mockImplementation(async signal => {
    const session = await create(signal);
    const type = session.type.bind(session);
    vi.spyOn(session, "type").mockImplementation(async input => {
      const result = await type(input);
      const { context } = session as unknown as { context: import("playwright-core").BrowserContext };
      fields.push(await context.pages()[0]!.getByRole("textbox").nth(fields.length).inputValue());
      return result;
    });
    return session;
  });
  let runtime: Awaited<ReturnType<typeof createAgentRuntime>> | undefined;
  const sinks: unknown[] = [];
  try {
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const url = "http://127.0.0.1:" + (server.address() as { port: number }).port + "/";
    runtime = await createAgentRuntime({ workingDir: project, approvalLevel: 1,
      overrides: { browserBackend: backend, skipLlamaHealthCheck: true, llamaComplete: async () => { throw Error("No inference"); } },
      handlers: { onAgentEvent: e => sinks.push(e), logSinks: [e => { sinks.push(e); }], traceSinks: [e => { sinks.push(e); }],
        onApprovalRequest: request => {
          sinks.push(approvalRequestPayload(request, runtime!.approvals));
          runtime!.approvals.resolve({ approvalId: request.approvalId, approved: true });
        } } });
    const active = runtime, session = active.createSession({ persist: false }), signal = new AbortController().signal;
    const invalid = "Invalid_Sentinel_3208", secret = "00000000000000731";
    let bad = "qty", attempts = 0;
    const ui = { present: (text: string) => sinks.push(text), requestParameter: async (p: { name: string }) => {
      sinks.push(p);
      if (bad === p.name) { attempts++; return invalid; }
      return p.name === "qty" ? secret : "kg";
    } };
    const command = (text: string) => active.runScenario!(session, text, ui, signal);
    const params = [{ name: "qty", type: "integer", min: 1, max: 999, secret: true },
      { name: "unit", type: "enum", values: ["pz", "kg"], secret: false }];
    const steps = [{ kind: "navigate", url }, { kind: "type", param: "qty", target: { role: "textbox", name: "Quantity" } },
      { kind: "type", param: "unit", target: { role: "textbox", name: "Unit" } }];
    writeFileSync(join(project, "test.json"), JSON.stringify({ version: 1, name: "ordinary", createdAt: "2026-12-16T00:00:00.000Z", params, steps }));
    const saved = await command("save test.json");
    expect(saved.ok).toBe(true);
    expect((await command("trust ordinary")).ok).toBe(true);
    for (bad of ["qty", "unit"]) {
      attempts = 0;
      const refused = await command("replay ordinary");
      sinks.push(refused);
      expect(refused.ok).toBe(false);
      expect(refused.text).toContain("three attempts");
      expect(attempts).toBe(3);
      expect(hits).toBe(0);
      expect(sessions).not.toHaveBeenCalled();
    }
    bad = "";
    const result = await command("replay ordinary");
    expect(result.ok, result.text).toBe(true);
    expect(hits).toBe(1);
    expect(fields).toEqual([secret, "kg"]);
    const exported = await command('export ordinary "copy.json"');
    expect(exported.ok).toBe(true);
    const imported = await command("save copy.json");
    expect(imported.ok).toBe(true);
    const hash = saved.text.match(/[0-9a-f]{64}/)![0];
    expect(exported.text).toContain(hash);
    expect(imported.text).toContain(hash);
    expect((await command("list")).text).toContain("not trusted");
    expect(active.sessionStore.load(session.id)).toBeNull();
    for (const value of [invalid, secret]) {
      expect(JSON.stringify({ sinks, result, exported, imported })).not.toContain(value);
      for (const file of [...allFiles(state), join(project, "copy.json")])
        expect(readFileSync(file).includes(Buffer.from(value)), file).toBe(false);
    }
    console.info("TYPED_ROUND", round, hits, attempts, hash);
  } finally {
    await runtime?.shutdown();
    await backend.shutdown();
    vi.unstubAllEnvs(); resetConfigCache();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}, 30000);

// An independent observer keeps polling even during the synchronous
// inventory. Only our PID/birth pairs go in, only counts and times come out.
const observeExit = String.raw`
$ErrorActionPreference = 'Stop'
function Get-EpochMillis { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function Test-OwnedProcess($row) {
  try {
    $proc = [Diagnostics.Process]::GetProcessById($row.pid)
  } catch [ArgumentException] { return $false }
  try {
    if ($proc.HasExited) { return $false }
    return ([DateTimeOffset]$proc.StartTime).ToUnixTimeMilliseconds() -eq $row.birth
  } catch [InvalidOperationException] { return $false }
  finally { $proc.Dispose() }
}
$line = [Console]::ReadLine()
if (!$line) { exit }
$data = ConvertFrom-Json -InputObject $line
$live = @($data.rows | Where-Object { Test-OwnedProcess $_ })
if ($data.root -notin $live.pid) { throw 'Browser identity missing' }
$total = $live.Count
[Console]::WriteLine('ready')
$line = [Console]::ReadLine()
if (!$line) { exit }
$start = [long]$line
$root = $null
do {
  $live = @($live | Where-Object { Test-OwnedProcess $_ })
  $ms = (Get-EpochMillis) - $start
  if ($null -eq $root -and $data.root -notin $live.pid) { $root = $ms }
  if (!$live.Count -or $ms -ge 10000) { break }
  [Threading.Thread]::Sleep(10)
} while ($true)
@{owned=$total; root=$root; last=$ms; capped=($ms -ge 10000); remaining=$live.Count} | ConvertTo-Json -Compress
`;

function replayTiming(start: number) {
  if (!enabled || process.platform !== "win32" || process.env.ATOMIC_AGENT_SCENARIO_TIMING !== "1") return;
  const times: Record<string, number> = {};
  const mark = (name: string) => { times[name] = performance.now() - start; };
  const load = () => cpus().reduce(({ total, idle }, { times: t }) => ({
    total: total + t.user + t.sys + t.idle + t.nice + t.irq, idle: idle + t.idle,
  }), { total: 0, idle: 0 });
  const before = load();
  const observer = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", observeExit],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  mark("observerSpawned");
  const lines = createInterface({ input: observer.stdout })[Symbol.asyncIterator]();
  // A failed observation is reported as missing, never a zero exit time.
  observer.on("error", () => observer.stdout.destroy());
  observer.stdin.on("error", () => observer.kill());
  let ready = false;
  return {
    mark,
    watch(context: import("playwright-core").BrowserContext) {
      context.once("page", () => mark("page"));
      const browser = context.browser()!;
      const close = browser.close.bind(browser);
      vi.spyOn(browser, "close").mockImplementation(async options => {
        mark("browserClosing");
        await close(options);
        mark("browserClosed");
        observer.stdin.end(String(Date.now()) + "\n");
      });
    },
    async identify(root: number, owned: ProcessIdentity[]) {
      const rows = owned.map(row => ({ pid: row.pid, birth: birthMs(row.birth) }));
      const birth = rows.find(row => row.pid === root)?.birth;
      observer.stdin.write(JSON.stringify({ root, rows: rows.filter(row => birth && row.birth && row.birth >= birth) }) + "\n");
      ready = (await lines.next()).value === "ready";
      mark("observerReady");
    },
    async report(mode: string, round: number, owned: ProcessIdentity[], residual?: number) {
      mark("end");
      const after = load();
      if (!observer.stdin.writableEnded) observer.stdin.end();
      try {
        const line = ready && (await lines.next()).value;
        const fast = line ? JSON.parse(line) : null;
        // Independent live handles, without a third full census. A failed
        // handle query cannot prove exit. Count only positive matches.
        const confirmedLive = fast && source === "native" ? owned.filter(row => {
          const proc = windowsProcess(row.pid);
          return proc && proc.pidStartTimeMs === birthMs(row.birth);
        }).length : null;
        mark("observed");
        const cpu = 100 * (1 - (after.idle - before.idle) / (after.total - before.total));
        console.info("CHECK_TIMING " + JSON.stringify({ source, mode, round, ...times, fast, confirmedLive, residual: residual ?? null, cpu, memory: 100 * (1 - freemem() / totalmem()) }));
      } finally { observer.kill(); }
    },
  };
}

import { afterAll } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const pending: Promise<void>[] = [];
afterAll(async () => { await Promise.all(pending); });
const psArgs = ["-ww", "-eo", "pid=,ppid=,lstart=,state=,command="];
function parseTable(data: string) {
  const rows = data.trim().split("\n").map(line => {
    const cols = line.trim().split(/\s+/);
    const pid = Number(cols[0]), parent = Number(cols[1]);
    if (cols.length < 8 || !Number.isInteger(pid) || !Number.isInteger(parent) ||
        !/^\d{4}$/.test(cols[6])) throw Error("Incomplete ps");
    const kind = /(?:^|\s)--type=(renderer|gpu-process|utility|zygote|broker|crashpad-handler)\b/.exec(line)?.[1] ?? "other";
    return { pid, parent, birth: cols.slice(2,7).join(" "), zombie: cols[7].includes("Z"), kind };
  });
  const result = new Map(rows.map(row => [row.pid, row]));
  if (!result.has(process.pid) || result.size !== rows.length) throw Error("Missing ps data");
  return result;
}
function observeMac(backend: PlaywrightBackend, mode: string, round: number) {
  if (process.platform !== "darwin" || !enabled || process.env.ATOMIC_AGENT_SCENARIO_TIMING !== "1") return;
  const proc = (backend as unknown as { spawnedProc?: import("node:child_process").ChildProcess }).spawnedProc;
  if (!proc?.pid) return;
  try {
    const root = proc.pid, table = parseTable(execFileSync("ps", psArgs, {encoding:"utf8", maxBuffer: 16777216}));
    if (!table.has(root)) return;
    const ids = new Set([root]);
    for (const id of ids) for (const row of table.values()) if (row.parent === id) ids.add(row.pid);
    const owned = Array.from(ids, id => table.get(id)!);
    let begin = performance.now(), exit: number | null = null, signal: string | null = null, sent = "none";
    const original = proc.kill.bind(proc);
    proc.kill = (sig = "SIGTERM") => {
      if (sent === "none") begin = performance.now();
      const ok = original(sig);
      if (ok) sent = String(sig);
      return ok;
    };
    proc.once("exit", (_code, sig) => { exit = performance.now() - begin; signal = sig; });
    return () => {
      const stop = performance.now();
      pending.push((async () => {
        const samples = await Promise.all([100,250,500,1000,3000,10000].map(async ms => {
          await new Promise(resolve => setTimeout(resolve, ms));
          const at = performance.now() - stop;
          try {
            const rows = parseTable((await promisify(execFile)("ps", psArgs, {maxBuffer:16777216})).stdout);
            const live: string[] = [], zombies: string[] = [];
            for (const row of owned) {
              const next = rows.get(row.pid);
              if (next?.birth === row.birth)
                (next.zombie ? zombies : live).push(row.pid === root ? "root" : row.kind);
            }
            return {ms, at, end: performance.now()-stop, live, zombies};
          } catch { return null; }
        }));
        console.info("MAC_EXIT "+JSON.stringify({mode,round,count:owned.length,exit,signal,sent,stop:stop-begin,samples}));
      })());
    };
  } catch { return; }
}
