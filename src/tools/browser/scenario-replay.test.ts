import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import type { ToolContext } from "../tool-registry.js";
import { createReadTargetCheck } from "../read-scope/confine-reads.js";
import { createScenarioStore } from "./scenario-store.js";
import { PlaywrightBackend } from "./playwright-backend.js";
import { createScenarioReplay, type ScenarioReplayDependencies } from "./scenario-replay.js";

let root: string, ctx: ToolContext, server: Server, url: string, backend: PlaywrightBackend;
let deps: ScenarioReplayDependencies, requests: ApprovalRequest[], deny: boolean, hits: number;
const ordinary = () => ({ version: 1, name: "ordinary", createdAt: "2026-12-01T10:00:00.000Z", params: [], steps: [
  { kind: "navigate", url }, { kind: "click", target: { role: "button", name: "Continue" } },
  { kind: "type", target: { role: "textbox", name: "City" }, text: "a/b // 1/2 react/jsx-runtime https://example.test" },
] });
beforeEach(async () => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario replay cittÃƒÂ  "))); mkdirSync(join(root, "state"));
  ctx = { workingDir: root, sessionId: "replay", stepIndex: 0, signal: new AbortController().signal };
  hits = 0; requests = []; deny = false;
  server = createServer((_req, res) => { hits++; res.setHeader("Content-Type", "text/html");
    res.end(`<button onclick="document.querySelector('p').textContent='Completed'">Continue</button><label>City<input oninput="document.querySelector('output').textContent=this.value"></label><label>Password<input type="password"></label><p>Ordinary project</p><output></output>`); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: !(deny && request.category === "browser_secret") }); } });
  const dangerous = { approvals: gate, approvalRequired: true };
  const checkRead = createReadTargetCheck({ grantedDirs: () => [], approvals: dangerous, readScope: () => "working-dir" });
  const store = createScenarioStore({ stateDir: () => join(root, "state"), memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead, approval: dangerous });
  backend = new PlaywrightBackend({ userDataDir: join(root, "browser"), noSandbox: process.env.ATOMIC_AGENT_TEST_CHROME_NO_SANDBOX === "1", channel: "chrome", headless: true, launchTimeoutMs: 15000 });
  deps = { store, backend, dangerous, policy: { blockedDomains: [], allowedDomains: ["127.0.0.1"] }, checkRead,
    dispatchGuard: () => null, onDispatch: () => {}, onUntrustedOutput: () => {}, requestParameter: async () => "ordinary parameter" };
});
afterEach(async () => { await backend.shutdown(); if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } rmSync(root, { recursive: true, force: true }); });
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
  const actual = backend.act.bind(backend);
  vi.spyOn(backend, "act").mockImplementation(input => { const pending = actual(input); started(); return pending; });
  const pending = createScenarioReplay(deps).run("ordinary", ctx);
  await stepStarted; abort.abort(); await expect(pending).rejects.toThrow();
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
it("enforces the total budget during a pending parameter request", async () => {
  const s = ordinary(); s.params = [{ name: "city", secret: false }] as never; s.steps[2] = { kind: "type", target: { role: "textbox", name: "City" }, param: "city" } as never;
  await trusted(s); deps.totalMs = 5000; deps.requestParameter = () => new Promise(() => {});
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
