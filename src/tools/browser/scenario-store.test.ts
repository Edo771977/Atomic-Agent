import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import type { ToolContext } from "../tool-registry.js";
import { createScenarioStore, SCENARIO_STORE_MAX, type ScenarioStoreDependencies } from "./scenario-store.js";
import { SCENARIO_CAPABILITY } from "./scenario-contract.js";
import { SCREEN_ELEMENTS_CAPABILITY } from "../os/screen/screen-element-contract.js";
const scenario = (name = "ordinary", text = "a/b // 1/2 react/jsx-runtime https://example.test") => ({ version: 1, name, createdAt: "2026-12-01T10:00:00.000Z",
  params: [{ name: "password", secret: true }], steps: [{ kind: "navigate", url: "https://example.test/project" }, { kind: "type", target: { role: "textbox", name: "Città" }, text }, { kind: "type", target: { role: "textbox", name: "Password" }, param: "password" }] });
let root: string, ctx: ToolContext, deps: ScenarioStoreDependencies, requests: ApprovalRequest[], decide: (request: ApprovalRequest) => Promise<boolean>;
const path = () => join(root, "state with spaces", "scenarios", "store.json");
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "scenario città "))); mkdirSync(join(root, "state with spaces"));
  ctx = { workingDir: root, sessionId: "scenario", stepIndex: 0, signal: new AbortController().signal }; requests = []; decide = async () => true;
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); void decide(request).then(approved => gate.resolve({ approvalId: request.approvalId, approved })); } });
  deps = { stateDir: () => join(root, "state with spaces"), memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead: async () => null, approval: { approvals: gate, approvalRequired: true } };
});
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });
it("stores canonical versioned ordinary data and binds trust to an explicit content hash", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  const before = await store.get("ordinary", ctx); expect(before.trusted).toBe(false);
  const trusted = await store.trust("ordinary", ctx); expect(trusted.trusted).toBe(true); expect(trusted.hash).toMatch(/^[a-f0-9]{64}$/);
  expect(requests.at(-1)).toMatchObject({ tool: "scenario.trust", oneShot: true, askEveryLevel: true });
  expect(requests.at(-1)!.preview).toContain(trusted.hash); expect(requests.at(-1)!.preview).toContain("react/jsx-runtime");
  const original = JSON.parse(readFileSync(path(), "utf8")); expect(original.version).toBe(1); expect(original.scenarios[0]).toEqual(scenario());
  expect(readFileSync(path(), "utf8")).not.toContain('"trusted"'); expect(Object.isFrozen(trusted.scenario.steps[0])).toBe(true);
  expect((await store.list(ctx))).toEqual(["ordinary"]);
  expect((await createScenarioStore(deps).get("ordinary", ctx)).trusted).toBe(false);
});
it("keeps canonical whitespace/key ordering trusted but revokes trust for changed content and another session", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx); const first = await store.trust("ordinary", ctx);
  const s = scenario(); await store.save(JSON.stringify({ steps: s.steps, params: s.params, createdAt: s.createdAt, name: s.name, version: s.version }, null, 2), ctx);
  expect((await store.get("ordinary", ctx)).hash).toBe(first.hash); expect((await store.get("ordinary", ctx)).trusted).toBe(true);
  expect((await store.get("ordinary", { ...ctx, sessionId: "worker" })).trusted).toBe(false);
  await store.save(JSON.stringify(scenario("ordinary", "new content")), ctx); expect((await store.get("ordinary", ctx)).trusted).toBe(false);
  expect((await store.trust("ordinary", ctx)).trusted).toBe(true);
});
it("refuses changed contents during approval and accepts a fresh content-specific approval", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  decide = async request => { if (request.tool === "scenario.trust") writeFileSync(path(), JSON.stringify({ version: 1, scenarios: [scenario("ordinary", "changed")] })); return true; };
  await expect(store.trust("ordinary", ctx)).rejects.toThrow(); expect((await store.get("ordinary", ctx)).trusted).toBe(false);
  decide = async () => true; expect((await store.trust("ordinary", ctx)).trusted).toBe(true);
});
it("revokes content trust after a valid direct edit of the stored data", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx); await store.trust("ordinary", ctx);
  writeFileSync(path(), JSON.stringify({ version: 1, scenarios: [scenario("ordinary", "edited on disk")] }));
  expect((await store.get("ordinary", ctx)).trusted).toBe(false); expect((await store.trust("ordinary", ctx)).trusted).toBe(true);
});
it.each(["javascript:alert(1)", "data:text/html,x", "blob:https://example.test/id", "view-source:https://example.test"])("revalidates stored URL %s and accepts an ordinary scenario", async url => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  const bad = scenario(); bad.steps[0] = { kind: "navigate", url } as never; writeFileSync(path(), JSON.stringify({ version: 1, scenarios: [bad] }));
  await expect(store.get("ordinary", ctx)).rejects.toThrow();
  writeFileSync(path(), JSON.stringify({ version: 1, scenarios: [scenario()] })); expect((await store.get("ordinary", ctx)).scenario).toEqual(scenario());
});
it.each([{ params: [{ name: "password", secret: true, default: "SECRET" }] }, { steps: Array(201).fill({ kind: "navigate", url: "https://example.test" }) }, { steps: [{ kind: "type", target: { role: "textbox", name: "x" }, text: "x".repeat(262145) }] }])("refuses invalid content %j before writing and accepts ordinary data", async change => {
  const store = createScenarioStore(deps); await expect(store.save(JSON.stringify({ ...scenario(), ...change }), ctx)).rejects.toThrow();
  expect(existsSync(path())).toBe(false); expect(requests).toEqual([]); await store.save(JSON.stringify(scenario()), ctx); expect(await store.list(ctx)).toEqual(["ordinary"]);
});
it("bounds the store count, allows ordinary replacement and revalidates the stored schema", async () => {
  mkdirSync(join(root, "state with spaces", "scenarios")); writeFileSync(path(), JSON.stringify({ version: 1, scenarios: Array.from({ length: SCENARIO_STORE_MAX }, (_, n) => scenario("flow_" + n)) }));
  const store = createScenarioStore(deps); await expect(store.save(JSON.stringify(scenario("overflow")), ctx)).rejects.toThrow();
  await store.save(JSON.stringify(scenario("flow_0", "normal update")), ctx); expect(await store.list(ctx)).toHaveLength(SCENARIO_STORE_MAX);
  writeFileSync(path(), JSON.stringify({ version: 2, scenarios: [] })); await expect(store.list(ctx)).rejects.toThrow();
});
it("does no store lookup for memory-disabled, incognito or cancelled calls", async () => {
  deps.stateDir = vi.fn(deps.stateDir); const store = createScenarioStore(deps); deps.memoryEnabled = () => false;
  await expect(store.list(ctx)).rejects.toThrow(); deps.memoryEnabled = () => true; ctx.incognito = true; await expect(store.save(JSON.stringify(scenario()), ctx)).rejects.toThrow();
  ctx.incognito = false; ctx.signal = AbortSignal.abort(); await expect(store.list(ctx)).rejects.toThrow(); expect(deps.stateDir).not.toHaveBeenCalled();
  ctx.signal = new AbortController().signal; await store.save(JSON.stringify(scenario()), ctx); expect(await store.list(ctx)).toHaveLength(1);
});
it("refuses hard links and escaped directory aliases, preserving an ordinary store", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx); linkSync(path(), join(root, "alias"));
  await expect(store.get("ordinary", ctx)).rejects.toThrow(); rmSync(join(root, "alias"));
  const directory = join(root, "state with spaces", "scenarios"); renameSync(directory, directory + "-original");
  symlinkSync(directory + "-original", directory, process.platform === "win32" ? "junction" : "dir"); await expect(store.list(ctx)).rejects.toThrow();
  rmSync(directory); renameSync(directory + "-original", directory); expect(await store.list(ctx)).toHaveLength(1);
});
it("refuses denied or cancelled trust without granting it and never enables replay or screen", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx); decide = async () => false;
  await expect(store.trust("ordinary", ctx)).rejects.toThrow(); expect((await store.get("ordinary", ctx)).trusted).toBe(false);
  expect(SCENARIO_CAPABILITY.replay).toBe(false); expect(SCREEN_ELEMENTS_CAPABILITY.backend).toBe(false); expect("replay" in store).toBe(false);
});
it("cancels a pending trust decision without retaining authority and accepts fresh approval", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  const abort = new AbortController(); ctx.signal = abort.signal; decide = async () => { abort.abort(); return true; };
  await expect(store.trust("ordinary", ctx)).rejects.toThrow(); ctx.signal = new AbortController().signal;
  expect((await store.get("ordinary", ctx)).trusted).toBe(false); decide = async () => true;
  expect((await store.trust("ordinary", ctx)).trusted).toBe(true);
});
it.each(["scope", "input", "read-check"])("refuses %s and accepts the ordinary admitted store", async kind => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  if (kind === "scope") deps.readRoots = () => [join(root, "outside")];
  if (kind === "input") deps.protectedInputs = () => [path()];
  if (kind === "read-check") deps.checkRead = async () => ({} as never);
  await expect(store.list(ctx)).rejects.toThrow(); deps.readRoots = () => [root]; deps.protectedInputs = () => []; deps.checkRead = async () => null;
  expect(await store.list(ctx)).toEqual(["ordinary"]);
});
it("rejects stale concurrent saves while retaining a valid ordinary store", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  const results = await Promise.allSettled([store.save(JSON.stringify(scenario("one")), ctx), store.save(JSON.stringify(scenario("two")), ctx)]);
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1); expect(await store.list(ctx)).toHaveLength(2);
});
it("keeps file localhost metadata inert for later replay admission", async () => {
  const store = createScenarioStore(deps), value = scenario(); value.steps[0] = { kind: "navigate", url: "file://localhost/R:/Project%20with%20spaces/page.html" } as never;
  await store.save(JSON.stringify(value), ctx); expect((await store.get("ordinary", ctx)).scenario.steps[0]).toEqual(value.steps[0]); expect("replay" in store).toBe(false);
});
it.skipIf(process.platform !== "win32")("accepts native Windows 8.3 and a drive other than C", async () => {
  const drive = ["R:", "S:", "T:", "U:", "V:", "W:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined();
  execFileSync("subst", [drive!, root]);
  try { deps.stateDir = () => drive! + "\\state with spaces"; await createScenarioStore(deps).save(JSON.stringify(scenario()), ctx); }
  finally { execFileSync("subst", [drive!, "/d"]); }
  const script = join(root, "short.vbs"); writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
  const short = execFileSync("cscript.exe", ["//Nologo", script, join(root, "state with spaces")], { encoding: "utf8", windowsHide: true }).trim(); expect(short).toContain("~");
  deps.stateDir = () => short; expect(await createScenarioStore(deps).list(ctx)).toEqual(["ordinary"]);
});

it("rejects lone-surrogate expansion after JSON encoding before writing, preserving ordinary long text", async () => {
  const store = createScenarioStore(deps);
  const large = (text: string) => ({ ...scenario(), steps: Array.from({ length: 50 }, () => ({ kind: "type", target: { role: "textbox", name: "Notes" }, text })) });
  const encoded = JSON.stringify(large(String.fromCharCode(0xd800).repeat(1400)));
  const raw = encoded.replaceAll("\\ud800", String.fromCharCode(0xd800));
  expect(Buffer.byteLength(raw)).toBeLessThan(262144); expect(Buffer.byteLength(encoded)).toBeGreaterThan(262144);
  await expect(store.save(raw, ctx)).rejects.toThrow(/Scenario store/); expect(existsSync(path())).toBe(false); expect(requests).toEqual([]);
  await store.save(JSON.stringify(large("a".repeat(1400))), ctx); expect((await store.get("ordinary", ctx)).scenario.steps).toHaveLength(50);
});
it("reports corrupt archives as a domain error without a raw SyntaxError", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  writeFileSync(path(), "{broken JSON");
  await expect(store.list(ctx)).rejects.toThrow("Scenario store is corrupt.");
  try { await store.list(ctx); } catch (e) { expect(e).not.toBeInstanceOf(SyntaxError); }
  writeFileSync(path(), JSON.stringify({ version: 1, scenarios: [scenario()] })); expect(await store.list(ctx)).toEqual(["ordinary"]);
});

it("names the corrupt archive and a manual remedy while preserving its exact bytes", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  const corrupt = "{inert broken archive"; writeFileSync(path(), corrupt);
  for (const action of [() => store.list(ctx), () => store.save(JSON.stringify(scenario()), ctx)]) {
    try { await action(); throw Error("unexpected success"); } catch (error) {
      expect((error as Error).message).toContain(path()); expect((error as Error).message).toMatch(/rename|move.*aside/i);
    }
    expect(readFileSync(path(), "utf8")).toBe(corrupt);
  }
  renameSync(path(), path() + ".corrupt"); await store.save(JSON.stringify(scenario()), ctx);
  expect(readFileSync(path() + ".corrupt", "utf8")).toBe(corrupt); expect(await store.list(ctx)).toEqual(["ordinary"]);
});
it("reports a future archive version as unsupported and preserves all exact bytes", async () => {
  const store = createScenarioStore(deps); await store.save(JSON.stringify(scenario()), ctx);
  const future = JSON.stringify({ version: 2, scenarios: [scenario()], futureField: "ordinary" }); writeFileSync(path(), future);
  for (const action of [() => store.list(ctx), () => store.save(JSON.stringify(scenario()), ctx)]) {
    await expect(action()).rejects.toThrow(/version.*unsupported/i);
    expect(readFileSync(path(), "utf8")).toBe(future);
  }
  writeFileSync(path(), JSON.stringify({ version: 1, scenarios: [scenario()] })); expect(await store.list(ctx)).toEqual(["ordinary"]);
});

it.runIf(process.env.ATOMIC_AGENT_SCENARIO_REPLAY_FS === "1").each(Array.from({ length: 20 }, (_, i) => i))("check changes trust round %i", async () => {
  const store = createScenarioStore(deps), original = scenario();
  await store.save(JSON.stringify(original), ctx);
  const first = await store.trust("ordinary", ctx);
  const check = { kind: "check", target: { role: "checkbox", name: "Salvato" }, state: "checked" };
  await store.save(JSON.stringify({ ...original, steps: [...original.steps, check] }), ctx);
  const changed = await store.get("ordinary", ctx);
  expect(changed.hash).not.toBe(first.hash);
  expect(changed.trusted).toBe(false);
  await store.trust("ordinary", ctx);
  expect(requests.at(-1)!.preview).toContain('"kind":"check"');
  expect(requests.at(-1)!.preview).toContain("Salvato");
});

it.runIf(process.env.ATOMIC_AGENT_SCENARIO_REPLAY_FS === "1").each(Array.from({ length: 20 }, (_, i) => i))("text changes trust round %i", async () => {
  const store = createScenarioStore(deps), original = scenario();
  await store.save(JSON.stringify(original), ctx);
  const first = await store.trust("ordinary", ctx);
  const text = { kind: "text", text: "Ordine salvato" };
  await store.save(JSON.stringify({ ...original, steps: [...original.steps, text] }), ctx);
  const changed = await store.get("ordinary", ctx);
  expect(changed.hash).not.toBe(first.hash);
  expect(changed.trusted).toBe(false);
  await store.trust("ordinary", ctx);
  expect(requests.at(-1)!.preview).toContain('"kind":"text","text":"Ordine salvato"');
});
