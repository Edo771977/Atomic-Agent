import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import { ToolRegistry, type ToolContext } from "../tool-registry.js";
import { approvalRequestPayload } from "../../sidecar/approval-payload.js";
import { maskSecrets, knownSecretsFromEnv } from "../../error-reporting/secret-detector.js";
import { processSecrets } from "../../error-reporting/process-secrets.js";
import { buildBrowserTools } from "./index.js";
import { createReadTargetCheck } from "../read-scope/confine-reads.js";
import { createScenarioStore } from "./scenario-store.js";
import { PlaywrightBackend } from "./playwright-backend.js";
import { createScenarioReplay, type ScenarioReplayDependencies } from "./scenario-replay.js";

let root: string, ctx: ToolContext, server: Server, url: string, backend: PlaywrightBackend;
let lastReplay: PlaywrightBackend | undefined, onReplayCreated: (child: PlaywrightBackend) => void;
function captureReplay() {
  const open = backend.createScenarioReplaySession.bind(backend);
  vi.spyOn(backend, "createScenarioReplaySession").mockImplementation(async signal => { const child = await open(signal); lastReplay = child; onReplayCreated(child); return child; });
}
let deps: ScenarioReplayDependencies, requests: ApprovalRequest[], deny: boolean, denyOffsite: boolean, hosts: string[], hits: number;
const ordinary = () => ({ version: 1, name: "ordinary", createdAt: "2026-12-01T10:00:00.000Z", params: [], steps: [
  { kind: "navigate", url }, { kind: "click", target: { role: "button", name: "Continue" } },
  { kind: "type", target: { role: "textbox", name: "City" }, text: "a/b // 1/2 react/jsx-runtime https://example.test" },
] });
beforeEach(async () => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario replay città "))); mkdirSync(join(root, "state"));
  ctx = { workingDir: root, sessionId: "replay", stepIndex: 0, signal: new AbortController().signal };
  hits = 0; hosts = []; requests = []; deny = false; denyOffsite = false; lastReplay = undefined; onReplayCreated = () => {};
  server = createServer((_req, res) => { hits++; hosts.push(_req.headers.host ?? ""); res.setHeader("Content-Type", "text/html");
    res.end(`<button onclick="document.querySelector('p').textContent='Completed'">Continue</button><label>City<input oninput="document.querySelector('output').textContent=this.value"></label><label>Password<input type="password"></label><p>Ordinary project</p><output></output>`); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: !(deny && request.category === "browser_secret") && !(denyOffsite && request.category === "browser_offsite") }); } });
  const dangerous = { approvals: gate, approvalRequired: true };
  const checkRead = createReadTargetCheck({ grantedDirs: () => [], approvals: dangerous, readScope: () => "working-dir" });
  const store = createScenarioStore({ stateDir: () => join(root, "state"), memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead, approval: dangerous });
  backend = new PlaywrightBackend({ userDataDir: join(root, "browser"), noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", channel: "chrome", headless: true, launchTimeoutMs: 15000 });
  captureReplay();
  deps = { store, backend, dangerous, policy: { blockedDomains: [], allowedDomains: ["127.0.0.1"] }, checkRead,
    dispatchGuard: () => null, onDispatch: () => {}, onUntrustedOutput: () => {}, requestParameter: async () => "ordinary parameter" };
});
// Browser shutdown and Windows profile deletion have separate OS completion;
// the bounded retry allows transient antivirus handles without sharing fixtures.
afterEach(async () => {
  const owned = backend, fixture = root, endpoint = server;
  await owned.shutdown();
  if (endpoint) { endpoint.closeAllConnections(); await new Promise<void>(resolve => endpoint.close(() => resolve())); }
  await rm(fixture, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); vi.restoreAllMocks();
}, 30000);

async function trusted(value: unknown = ordinary()) { await deps.store.save(JSON.stringify(value), ctx); await deps.store.trust("ordinary", ctx); }
it("executes ordinary navigation, click, field input and text read in real Chromium", async () => {
  await trusted(); const result = await createScenarioReplay(deps).run("ordinary", ctx);
  expect(result.completed).toBe(3); expect(result.text).toContain("Completed"); expect(result.text).toContain("react/jsx-runtime"); expect(hits).toBeGreaterThan(0);
}, 30000);
it("requires trust again after disk edits and accepts fresh ordinary approval", async () => {
  await trusted(); const file = join(root, "state/scenarios/store.json"), value = JSON.parse(readFileSync(file, "utf8"));
  value.scenarios[0].steps[0].url += "changed"; writeFileSync(file, JSON.stringify(value));
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(/trust|approval/i); expect(hits).toBe(0);
  await deps.store.trust("ordinary", ctx); expect((await createScenarioReplay(deps).run("ordinary", ctx)).completed).toBe(3);
}, 30000);
it("refuses screen steps clearly before browser activity", async () => {
  await trusted(); const file = join(root, "state/scenarios/store.json"), value = JSON.parse(readFileSync(file, "utf8"));
  value.scenarios[0].steps = [{ kind: "screen", action: "click" }]; writeFileSync(file, JSON.stringify(value));
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(/screen.*unsupported/i); expect(hits).toBe(0);
});
it.each(["javascript:void(0)", "data:text/html,ordinary", "blob:https://example.test/id", "view-source:https://example.test"])("refuses forbidden URL %s without opening it", async forbidden => {
  await trusted(); const file = join(root, "state/scenarios/store.json"), value = JSON.parse(readFileSync(file, "utf8"));
  value.scenarios[0].steps[0].url = forbidden; writeFileSync(file, JSON.stringify(value));
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(); expect(hits).toBe(0);
});
it("uses the existing domain and egress refusals before network and accepts the allowed host", async () => {
  await trusted(); deps.policy = { blockedDomains: ["127.0.0.1"], allowedDomains: [] };
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(); expect(hits).toBe(0);
  deps.policy = { blockedDomains: [], allowedDomains: ["127.0.0.1"] };
  deps.dispatchGuard = () => new Error("browser egress denied"); await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(); expect(hits).toBe(0);
  deps.dispatchGuard = () => null; expect((await createScenarioReplay(deps).run("ordinary", ctx)).completed).toBe(3);
}, 30000);
it("cancels between steps before applying the next action", async () => {
  await trusted(); const abort = new AbortController(); ctx.signal = abort.signal;
  deps.onUntrustedOutput = () => abort.abort();
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow();
}, 30000);
it("cancels during an actual pending page wait and allows a fresh ordinary replay", async () => {
  const s = ordinary(); s.steps = [{ kind: "navigate", url }, { kind: "act", action: { action: "wait", text: "Never appears", state: "visible", timeoutMs: 30000 } }] as never;
  await trusted(s); const abort = new AbortController(); ctx.signal = abort.signal;
  let started!: () => void; const stepStarted = new Promise<void>(resolve => { started = resolve; });
  await backend.navigate({ url: url + "parallel" });
  onReplayCreated = child => { const actual = child.act.bind(child); vi.spyOn(child, "act").mockImplementation(input => { const pending = actual(input); started(); return pending; }); };
  const pending = createScenarioReplay(deps).run("ordinary", ctx);
  await stepStarted; abort.abort(); await expect(pending).rejects.toThrow(); expect(await backend.currentUrl()).toBe(url + "parallel");
  ctx.signal = new AbortController().signal; await trusted(); expect((await createScenarioReplay(deps).run("ordinary", ctx)).completed).toBe(3);
}, 30000);
it("requests sensitive parameters at use time, masks reflection and saves no value", async () => {
  const s = ordinary(); s.params = [{ name: "credential", secret: true }] as never;
  s.steps[2] = { kind: "type", target: { role: "textbox", name: "City" }, param: "credential" } as never;
  const sentinel = "inert-fixture-sensitive-value"; let asked = 0;
  deps.requestParameter = async () => { asked++; return sentinel; }; await trusted(s);
  const result = await createScenarioReplay(deps).run("ordinary", ctx);
  expect(asked).toBe(1); expect(JSON.stringify(result)).not.toContain(sentinel);
  expect(readFileSync(join(root, "state/scenarios/store.json"), "utf8")).not.toContain(sentinel);
}, 30000);
it("keeps protected-field approvals and a human denial stops the action", async () => {
  const s = ordinary(); s.steps[2] = { kind: "type", target: { role: "textbox", name: "Password" }, text: "inert-password" } as never;
  await trusted(s); deny = true; await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow();
  expect(requests.some(r => r.category === "browser_secret")).toBe(true);
  deny = false; deps.dangerous.approvals.clearSessionGrants(ctx.sessionId); expect((await createScenarioReplay(deps).run("ordinary", ctx)).completed).toBe(3);
}, 30000);
it("rejects attached or user browsers and accepts the agent-owned session", async () => {
  await trusted(); const own = deps.backend;
  deps.backend = new PlaywrightBackend({ userDataDir: join(root, "browser"), noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", channel: "chrome", headless: true, launchTimeoutMs: 1000, connect: "user-chrome" });
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(/agent.*browser/i);
  deps.backend = own; expect((await createScenarioReplay(deps).run("ordinary", ctx)).completed).toBe(3);
}, 30000);

it("keeps file localhost under native URL and read-scope checks and accepts an ordinary project page", async () => {
  const file = join(root, "project with spaces.html"); writeFileSync(file, "<h1>Ordinary local project</h1>");
  const s = ordinary(); s.steps = [{ kind: "navigate", url: pathToFileURL(file).href.replace("file:///", "file://localhost/") }];
  await trusted(s); expect((await createScenarioReplay(deps).run("ordinary", ctx)).text).toContain("Ordinary local project");
  deps.checkRead = async () => ({ tool: "browser.navigate", status: "error", summary: "protected input", details: {}, truncated: false });
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow();
}, 30000);
it("detects a scenario changed while a parameter is requested and accepts its fresh approval", async () => {
  const s = ordinary(); s.params = [{ name: "city", secret: false }] as never; s.steps[2] = { kind: "type", target: { role: "textbox", name: "City" }, param: "city" } as never;
  await trusted(s); deps.requestParameter = async () => {
    const file = join(root, "state/scenarios/store.json"), value = JSON.parse(readFileSync(file, "utf8"));
    value.scenarios[0].steps[0].url += "changed"; writeFileSync(file, JSON.stringify(value)); return "ordinary city";
  };
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(/trust|approval/i);
  deps.requestParameter = async () => "ordinary city"; await deps.store.trust("ordinary", ctx);
  expect((await createScenarioReplay(deps).run("ordinary", ctx)).completed).toBe(3);
}, 30000);
it("enforces the separate input budget during a pending parameter request", async () => {
  const s = ordinary(); s.params = [{ name: "city", secret: false }] as never; s.steps[2] = { kind: "type", target: { role: "textbox", name: "City" }, param: "city" } as never;
  await trusted(s); deps.totalMs = 5000; deps.parameterInputMs = 50; deps.requestParameter = () => new Promise(() => {});
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(/time limit/);
}, 15000);
it("bounds output at whole lines including an unclosed quote or cut path", async () => {
  server.removeAllListeners("request"); server.on("request", (_req, res) => {
    res.setHeader("Content-Type", "text/html"); res.end("<p>Ordinary a/b // 1/2 react/jsx-runtime https://example.test</p><p>" + "q".repeat(17000) + '&quot;C:/unfinished-path</p>');
  });
  const s = ordinary(); s.steps = [{ kind: "navigate", url }]; await trusted(s);
  const result = await createScenarioReplay(deps).run("ordinary", ctx);
  expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(16384); expect(result.text).toContain("react/jsx-runtime");
  expect(result.text).not.toContain("unfinished-path"); expect(result.text).toContain("truncated");
}, 30000);

it("blocks an unapproved test host before the browser sends a request and accepts fresh consent", async () => {
  const offsite = url.replace("127.0.0.1", "localhost"), s = ordinary(); s.steps = [{ kind: "navigate", url }, { kind: "navigate", url: offsite }];
  await backend.navigate({ url: url + "parallel" }); await trusted(s); denyOffsite = true;
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow();
  expect(requests.some(r => r.category === "browser_offsite")).toBe(true); expect(hosts.some(host => host.startsWith("localhost:"))).toBe(false);
  expect(await backend.currentUrl()).toBe(url + "parallel");
  denyOffsite = false; deps.dangerous.approvals.clearSessionGrants(ctx.sessionId);
  expect((await createScenarioReplay(deps).run("ordinary", ctx)).completed).toBe(2); expect(hosts.some(host => host.startsWith("localhost:"))).toBe(true);
}, 30000);

it("keeps reflected sensitive parameters in the disposable replay context", async () => {
  const baseline = processSecrets(); server.removeAllListeners("request");
  server.on("request", (_req, res) => { res.setHeader("Content-Type", "text/html");
    res.end(`<label>City<input oninput="const v=this.value; console.log(v);document.title=v;document.querySelector('output').textContent=v; void fetch('/echo?q='+encodeURIComponent(v));"></label><output></output>`); });
  const s = ordinary(); s.params = [{ name: "credential", secret: true }] as never; s.steps = [{ kind: "navigate", url }, { kind: "type", target: { role: "textbox", name: "City" }, param: "credential" }] as never;
  const secret = "Inert fixture credential città 🌍 " + "a".repeat(800); deps.requestParameter = async () => secret;
  onReplayCreated = child => { const type = child.type.bind(child); vi.spyOn(child, "type").mockImplementation(async input => { const result = await type(input); await expect.poll(() => child.debugLog().network(false).some(e=>e.url.includes("/echo"))).toBe(true); return result; }); };
  await trusted(s); await createScenarioReplay(deps).run("ordinary", ctx);
  expect(lastReplay).toBeDefined();
  expect(JSON.stringify(lastReplay!.debugLog().console(false))).not.toContain(secret.slice(0, 60));
  expect(JSON.stringify(lastReplay!.debugLog().network(false))).not.toContain(encodeURIComponent(secret).slice(0, 80));
  const registry = new ToolRegistry(); for (const tool of buildBrowserTools(backend, deps.dangerous, deps.policy)) registry.register(tool);
  const read = await registry.invoke("browser.read_aria", { mode: "full" }, ctx);
  expect(JSON.stringify(read)).not.toContain(secret.slice(0, 60));
  expect(readFileSync(join(root, "state/scenarios/store.json"), "utf8")).not.toContain(secret);
  await backend.shutdown(); expect(processSecrets()).toEqual(baseline);
}, 30000);
it("keeps ordinary nonsensitive parameter text visible", async () => {
  const s = ordinary(); s.params = [{ name: "city", secret: false }] as never; s.steps[2] = { kind: "type", target: { role: "textbox", name: "City" }, param: "city" } as never;
  const text = "a/b // 1/2 react/jsx-runtime https://example.test"; deps.requestParameter = async () => text; await trusted(s);
  expect((await createScenarioReplay(deps).run("ordinary", ctx)).text).toContain(text);
}, 30000);
it("bounds masking-only registrations and accepts fresh values after owned browser shutdown", async () => {
  const instance = backend as PlaywrightBackend & { retainScenarioSecret(value: string): void };
  for (let i = 0; i < 1024; i++) instance.retainScenarioSecret("inert-fixture-" + i);
  expect(() => instance.retainScenarioSecret("another-inert-fixture")).toThrow();
  expect(() => instance.retainScenarioSecret("inert-fixture-0")).not.toThrow();
  await backend.shutdown(); expect(() => instance.retainScenarioSecret("ordinary Unicode città 🌍")).not.toThrow();
  expect(() => instance.retainScenarioSecret(String.fromCharCode(0xd800))).toThrow();
});

it.each(["agent", "temp"] as const)("refuses automatic downloads from a replay click in %s and preserves fresh default browsing", async profile => {
  // Chromium Linux download events are unreliable in a Unicode profile directory.
  // Keep the project Unicode, but use an isolated ASCII profile with spaces.
  const profileRoot = mkdtempSync(join(tmpdir(), "scenario download profile "));
  await backend.shutdown(); backend = new PlaywrightBackend({ userDataDir: join(profileRoot, "browser"), profile, noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", channel: "chrome", headless: true, launchTimeoutMs: 15000 }); deps.backend = backend;
  try {
  server.removeAllListeners("request"); server.on("request", (req, res) => {
    if (req.url === "/fixture.txt") { res.setHeader("Content-Disposition", 'attachment; filename="inert-fixture.txt"'); res.end("ordinary inert fixture"); }
    else { res.setHeader("Content-Type", "text/html"); res.end("<button onclick=\"location.href='/fixture.txt'\">Export fixture</button>"); }
  });
  const downloadOrdinary = async () => {
    await backend.navigate({ url }); const context = (backend as unknown as { context: import("playwright-core").BrowserContext }).context;
    const page = context.pages().find(candidate => candidate.url() === url)!; expect(page).toBeDefined();
    const calls = vi.spyOn(context.browser()!, "newBrowserCDPSession"); await backend.snapshot(); expect(calls).not.toHaveBeenCalled(); calls.mockRestore();
    const pending = page.waitForEvent("download", { timeout: 5000 }); await page.getByRole("button", { name: "Export fixture" }).click();
    const download = await pending; expect(await download.failure()).toBeNull();
    expect(readFileSync((await download.path())!, "utf8")).toBe("ordinary inert fixture"); await download.delete();
  };
  await downloadOrdinary();
  const blocked: Promise<string | null>[] = []; captureReplay();
  onReplayCreated = child => { const context = (child as unknown as { context: import("playwright-core").BrowserContext }).context; context.on("page", page => { page.on("download", d => { blocked.push(d.failure()); }); });
    const click = child.click.bind(child); vi.spyOn(child,"click").mockImplementation(async input => { const result = await click(input); await expect.poll(()=>blocked.length).toBeGreaterThan(0); await Promise.all(blocked); return result; });
  };
  const s = ordinary(); s.steps = [{ kind: "navigate", url }, { kind: "click", target: { role: "button", name: "Export fixture" } }] as never; await trusted(s);
  await expect(createScenarioReplay(deps).run("ordinary", ctx)).rejects.toThrow(/download.*refused/i);
  expect(blocked.length).toBeGreaterThan(0); for (const failure of blocked) expect(await failure).toBeTruthy();
  // Replay closed only its context: download settings of the live agent browser are unchanged.
  await downloadOrdinary();
  } finally { await backend.shutdown(); await rm(profileRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
}, 30000);

it.each([{ password: false, pressEnter: true }, { password: false, pressEnter: false }, { password: true, pressEnter: true }])("review correction hides secret input from previews and host observers: %j", async ({ password, pressEnter }) => {
  server.removeAllListeners("request"); server.on("request", (_req,res) => { res.setHeader("Content-Type","text/html"); res.end('<form action="/done"><label>City<input name="c" ' + (password ? 'type="password"' : '') + '></label></form>'); });
  const sentinel = "inert-sentinel-SECRET-9876", s = ordinary(); s.params = [{ name: "credential", secret: true }] as never;
  s.steps = [{ kind: "navigate", url }, { kind: "type", target: { role: "textbox", name: "City" }, param: "credential", pressEnter }] as never;
  // Password ARIA role is still textbox in Chromium's AI snapshot.
  const trace: unknown[] = [], history: unknown[] = []; deps.requestParameter = async () => sentinel;
  deps.onDispatch = (name,args) => { trace.push([name,{ ...args }]); }; deps.dispatchGuard = (name,args) => { history.push([name,{ ...args }]); return null; };
  const invocations = vi.spyOn(ToolRegistry.prototype, "invoke"); await trusted(s);
  const result = await createScenarioReplay(deps).run("ordinary",ctx);
  const prompts = requests.filter(r => r.tool === "browser.type");
  if (pressEnter || password) { expect(prompts).toHaveLength(1); expect(prompts[0]!.preview).toContain(`${sentinel.length} chars (hidden)`); }
  const payloads = prompts.map(r => approvalRequestPayload(r,deps.dangerous.approvals));
  const all = JSON.stringify({ requests, payloads, trace, history, invocations: invocations.mock.calls.map(([name,args])=>[name,args]), result });
  expect(all).not.toContain(sentinel); expect(readFileSync(join(root,"state/scenarios/store.json"),"utf8")).not.toContain(sentinel);
  invocations.mockRestore();
},30000);
it.each(["a","1234"])("review correction keeps short secret %s local to the replay", async secret => {
  const text = "build a test of a module; fixture PIN 1234", baseline = maskSecrets(text,knownSecretsFromEnv());
  const s = ordinary(); s.params = [{name:"credential",secret:true}] as never; s.steps[2] = {kind:"type",target:{role:"textbox",name:"City"},param:"credential"} as never;
  deps.requestParameter = async () => secret;
  deps.onUntrustedOutput = () => { expect(maskSecrets(text,knownSecretsFromEnv())).toBe(baseline); };
  await trusted(s); const result = await createScenarioReplay(deps).run("ordinary",ctx);
  expect(result.text).not.toContain(`value: ${secret}`); expect(result.text).toContain("redacted"); expect(maskSecrets(text,knownSecretsFromEnv())).toBe(baseline);
},30000);
it("review correction excludes human input time from the execution budget", async () => {
  await backend.ensureReady(); const s = ordinary(); s.params = [{name:"city",secret:false}] as never; s.steps[2] = {kind:"type",target:{role:"textbox",name:"City"},param:"city"} as never;
  deps.totalMs = 2000; deps.requestParameter = async () => { await new Promise(resolve=>setTimeout(resolve,2200)); return "ordinary city"; };
  await trusted(s); expect((await createScenarioReplay(deps).run("ordinary",ctx)).completed).toBe(3);
},30000);

it("review correction preserves a human denial with smart approval low and stores no secret key", async () => {
  server.removeAllListeners("request"); server.on("request", (_req,res) => { res.setHeader("Content-Type","text/html"); res.end('<form action="/done"><label>City<input name="c"></label></form>'); });
  const sentinel = "inert-sentinel-SECRET-9876", s = ordinary(); s.params = [{name:"credential",secret:true}] as never;
  s.steps = [{kind:"navigate",url},{kind:"type",target:{role:"textbox",name:"City"},param:"credential",pressEnter:true}] as never;
  let allow = false; const gate = new ApprovalGate({level:1,emit:request=> { requests.push(request); gate.resolve({approvalId:request.approvalId,approved:allow || request.tool!=="browser.type"}); }});
  deps.dangerous = {approvals:gate,approvalRequired:true}; deps.requestParameter = async()=>sentinel; await trusted(s);
  const type = vi.spyOn(PlaywrightBackend.prototype,"type"); await expect(createScenarioReplay(deps).run("ordinary",ctx)).rejects.toThrow();
  const denied = JSON.stringify(gate,(_key,value)=>value instanceof Map?[...value]:value instanceof Set?[...value]:value); expect(denied).not.toContain(sentinel);
  const review = vi.fn(async()=>({risk:"low" as const,reason:"fixture"})); gate.setRiskReviewer({enabled:()=>true,review});
  await expect(createScenarioReplay(deps).run("ordinary",ctx)).rejects.toThrow(); expect(type).not.toHaveBeenCalled(); expect(requests.filter(r=>r.tool==="browser.type")).toHaveLength(1);
  gate.clearSessionGrants(ctx.sessionId); gate.setRiskReviewer(undefined); const emitted = requests.length;
  allow = true;
  expect((await createScenarioReplay(deps).run("ordinary",ctx)).completed).toBe(2); expect(type).toHaveBeenCalledOnce(); expect(requests.length).toBeGreaterThan(emitted);
},30000);

it("opens the agent-owned session for an allowed empty scenario", async () => {
  await trusted({ ...ordinary(), steps: [] });
  const result = await createScenarioReplay(deps).run("ordinary", ctx);
  expect(result.completed).toBe(0);
  expect(backend.createScenarioReplaySession).toHaveBeenCalledTimes(1);
  expect(hits).toBe(0);
}, 30000);
