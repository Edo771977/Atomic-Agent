import { BrowserShutdownUncertainError } from "../tools/browser/windows-chrome-job.js";
/** Simulated: no host files, processes or browser. */
import { beforeEach, expect, it, vi } from "vitest";
import { resolve, join } from "node:path";
import { createScenarioConsumer, type ScenarioConsumerDependencies } from "./scenario-consumer.js";
import type { ToolContext } from "../tools/tool-registry.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import { parseScenarioContract } from "../tools/browser/scenario-contract.js";
const io = vi.hoisted(() => ({ realpath: vi.fn(), lstat: vi.fn(), read: vi.fn() }));
vi.mock("node:fs/promises", () => ({ realpath: io.realpath, lstat: io.lstat }));
vi.mock("../tools/read-scope/read-admitted-file.js", () => ({ readAdmittedFile: io.read }));
const factories = vi.hoisted(() => ({ store: vi.fn(), replay: vi.fn() }));
vi.mock("../tools/browser/scenario-store.js", () => ({ createScenarioStore: factories.store }));
vi.mock("../tools/browser/scenario-replay.js", () => ({ createScenarioReplay: factories.replay, SCENARIO_REPLAY_LIMITS: { outputBytes: 16384 } }));
const root = resolve("project with spaces città", "subproject");
const file = join(root, "flow.json");
const scenario = () => ({ version: 1, name: "ordinary", createdAt: "2026-12-13T00:00:00.000Z", params: [], steps: [{ kind: "navigate", url: "http://127.0.0.1:1234/" }, { kind: "click", target: { role: "button", name: "Continue" } }] });
const info = (ino = 1n, size = 200n) => ({ dev: 1n, ino, size, mtimeNs: 1n, ctimeNs: 1n, isFile: () => true });
let deps: ScenarioConsumerDependencies, ctx: ToolContext, store: any, run: ReturnType<typeof vi.fn>, present: ReturnType<typeof vi.fn<(text: string) => void>>;
beforeEach(() => {
  vi.resetAllMocks();
  ctx = { sessionId: "ordinary", workingDir: root, stepIndex: 0, signal: new AbortController().signal };
  let trusted = false;
  store = { list: vi.fn(async () => ["ordinary"]), get: vi.fn(async () => ({ scenario: parseScenarioContract(JSON.stringify(scenario()))!, hash: "a".repeat(64), trusted })),
    save: vi.fn(async () => ({ name: "ordinary", hash: "a".repeat(64) })), trust: vi.fn(async () => { trusted = true; }), forgetTrust: vi.fn(async () => { trusted = false; }) };
  factories.store.mockReturnValue(store); run = vi.fn(async () => ({ completed: 2, hash: "a".repeat(64), text: "Ordinary page", untrusted: true })); factories.replay.mockReturnValue({ run });
  io.realpath.mockImplementation(async (path: string) => path); io.lstat.mockImplementation(async () => info()); io.read.mockImplementation(async () => Buffer.from(JSON.stringify(scenario())));
  present = vi.fn();
  deps = { enabled: () => true, browserEnabled: () => true, stateDir: () => join(root, "state"), readRoots: () => [root], protectedInputs: () => [], memoryEnabled: () => true,
    checkRead: vi.fn(async () => null), approval: { approvalRequired: true, approvals: new ApprovalGate({ level: 1, emit: () => {} }) },
    backend: () => ({ scenarioReplayAllowed: () => true }) as never, policy: () => ({ allowedDomains: [], blockedDomains: [] }),
    dispatchGuard: vi.fn(() => null), onDispatch: vi.fn(), onUntrustedOutput: vi.fn(), maskOutput: value => value.replaceAll("SECRET_SENTINEL", "[redacted]") };
});
const ui = () => ({ present, requestParameter: vi.fn(async () => null) });
it.each(["list", 'export ordinary "new.json"', "save flow.json", "trust ordinary", "replay ordinary", "bad"])("disabled %s has zero access and an activation message (default/main parity)", async command => {
  deps.enabled = () => false; const result = await createScenarioConsumer(deps).execute(command, ctx, ui());
  expect(result.text).toContain("browser.scenarios.enabled");
  expect(factories.store).not.toHaveBeenCalled(); expect(factories.replay).not.toHaveBeenCalled();
  expect(io.realpath).not.toHaveBeenCalled(); expect(io.lstat).not.toHaveBeenCalled(); expect(io.read).not.toHaveBeenCalled(); expect(deps.checkRead).not.toHaveBeenCalled(); expect(deps.onDispatch).not.toHaveBeenCalled();
});
it("imports from a project subfolder with spaces/Unicode, revokes trust, lists metadata, trusts and replays", async () => {
  const consumer = createScenarioConsumer(deps);
  expect((await consumer.execute('save "flow.json"', ctx, ui())).ok).toBe(true);
  expect(store.save).toHaveBeenCalledWith(JSON.stringify(scenario()), ctx, expect.objectContaining({ verify: expect.any(Function), present: expect.any(Function) })); expect(store.forgetTrust).toHaveBeenCalledWith("ordinary", ctx);
  expect(io.read).toHaveBeenCalledWith(file, 262144, ctx.signal, true);
  const list = await consumer.execute("list", ctx, ui()); expect(list.text).toContain("ordinary"); expect(list.text).toContain("127.0.0.1"); expect(list.text).toContain("2");
  expect((await consumer.execute("replay ordinary", ctx, ui())).ok).toBe(true); expect(store.trust).toHaveBeenCalledTimes(1); expect(run).toHaveBeenCalledWith("ordinary", ctx);
  const summary = present.mock.calls[0]![0]; expect(summary).toContain(root); expect(summary).toContain("a".repeat(64));
  await consumer.execute("replay ordinary", ctx, ui()); expect(store.trust).toHaveBeenCalledTimes(1);
  expect(factories.replay.mock.calls[0]![0]).toMatchObject({ checkRead: deps.checkRead, dispatchGuard: deps.dispatchGuard, onDispatch: deps.onDispatch, onUntrustedOutput: deps.onUntrustedOutput });
  expect(factories.replay.mock.calls[0]![0]).not.toHaveProperty("screenLinux");
});
it.each(["scope", "protected", "symlink", "hardlink", "replaced", "grew", "replaced-during-read", "grew-during-read", "directory", "json", "screen", "oversize", "check"])("save refuses %s with human recovery, then accepts ordinary input", async kind => {
  if (kind === "protected") deps.protectedInputs = () => [file];
  if (kind === "symlink") io.realpath.mockImplementation(async path => path === file ? resolve(root, "..", "outside.json") : path);
  if (kind === "replaced" || kind === "grew") io.lstat.mockResolvedValueOnce(info()).mockResolvedValueOnce(kind === "grew" ? info(1n, 201n) : info(2n));
  if (kind.endsWith("-during-read")) io.read.mockImplementationOnce(async () => { io.lstat.mockResolvedValue(kind === "grew-during-read" ? info(1n, 201n) : info(2n)); return Buffer.from(JSON.stringify(scenario())); });
  if (kind === "directory") io.lstat.mockResolvedValue({ ...info(), isFile: () => false });
  if (kind === "hardlink") io.lstat.mockResolvedValue({ ...info(), nlink: 2n });
  if (kind === "json") io.read.mockResolvedValue(Buffer.from("{broken"));
  if (kind === "screen") io.read.mockResolvedValue(Buffer.from(JSON.stringify({ ...scenario(), steps: [{ kind: "screen" }] })));
  if (kind === "oversize") io.lstat.mockResolvedValue(info(1n, 262145n));
  if (kind === "check") (deps.checkRead as any).mockResolvedValue({ status: "error" });
  const consumer = createScenarioConsumer(deps), result = await consumer.execute(kind === "scope" ? "save ../outside.json" : "save flow.json", ctx, ui());
  expect(result.ok).toBe(false); expect(result.text).toMatch(/human|choose|review/i); expect(store.save).not.toHaveBeenCalled();
  io.realpath.mockImplementation(async path => path); io.lstat.mockImplementation(async () => info()); io.read.mockResolvedValue(Buffer.from(JSON.stringify(scenario()))); deps.protectedInputs = () => []; (deps.checkRead as any).mockResolvedValue(null);
  expect((await consumer.execute("save flow.json", ctx, ui())).ok).toBe(true);
});
it("accepts a canonical in-project alias spelling, including native short-name paths", async () => {
  const alias = resolve(root, "..", "SHORT~1", "flow.json");
  io.realpath.mockImplementation(async path => path === alias ? file : path);
  expect((await createScenarioConsumer(deps).execute(`save "${alias}"`, ctx, ui())).ok).toBe(true);
});
it.each(["incognito", "memory"])("%s refuses before any access and permits ordinary recovery", async kind => {
  if (kind === "incognito") ctx.incognito = true; else deps.memoryEnabled = () => false;
  const consumer = createScenarioConsumer(deps); expect((await consumer.execute("save flow.json", ctx, ui())).text).toMatch(/incognito|memory/i);
  expect(factories.store).not.toHaveBeenCalled(); expect(io.realpath).not.toHaveBeenCalled();
  ctx.incognito = false; deps.memoryEnabled = () => true; expect((await consumer.execute("save flow.json", ctx, ui())).ok).toBe(true);
});
it("refuses screen content before trust and browser creation, then permits ordinary replay", async () => {
  store.get.mockResolvedValueOnce({ scenario: { ...scenario(), steps: [{ kind: "screen" }] }, hash: "x", trusted: false });
  const consumer = createScenarioConsumer(deps); expect((await consumer.execute("replay ordinary", ctx, ui())).ok).toBe(false);
  expect(store.trust).not.toHaveBeenCalled(); expect(factories.replay).not.toHaveBeenCalled(); expect((await consumer.execute("replay ordinary", ctx, ui())).ok).toBe(true);
});
it("masks output and exceptions without echoing external errors, and never retries uncertain actions", async () => {
  run.mockRejectedValueOnce(Error("SECRET_SENTINEL")); const result = await createScenarioConsumer(deps).execute("replay ordinary", ctx, ui());
  expect(result.ok).toBe(false); expect(result.text).toContain("review"); expect(result.text).not.toContain("SECRET_SENTINEL"); expect(run).toHaveBeenCalledTimes(1);
});
it("keeps the complete replay presentation, including its metadata, within 16 KiB", async () => {
  run.mockResolvedValueOnce({ completed: 2, hash: "a".repeat(64), text: Array(2000).fill("ordinary città 界").join("\n"), untrusted: true });
  const result = await createScenarioConsumer(deps).execute("replay ordinary", ctx, ui());
  expect(result.ok).toBe(true); expect(Buffer.byteLength(result.text)).toBeLessThanOrEqual(16384); expect(result.text).toContain("truncated");
});
it("keeps a disabled browser inert, then permits ordinary agent replay", async () => {
  deps.browserEnabled = () => false; deps.backend = vi.fn(deps.backend);
  const consumer = createScenarioConsumer(deps); expect((await consumer.execute("replay ordinary", ctx, ui())).ok).toBe(false); expect(deps.backend).not.toHaveBeenCalled();
  deps.browserEnabled = () => true; expect((await consumer.execute("replay ordinary", ctx, ui())).ok).toBe(true);
});
it("does not inherit content trust when a session id is reused by another birth", async () => {
  const consumer = createScenarioConsumer(deps);
  await consumer.execute("replay ordinary", ctx, ui(), "birth-one");
  const freshStore = { ...store, get: vi.fn(async () => ({ scenario: parseScenarioContract(JSON.stringify(scenario()))!, hash: "a".repeat(64), trusted: false })) };
  factories.store.mockReturnValue(freshStore);
  const result = await consumer.execute("list", ctx, ui(), "birth-two");
  expect(result.text).toContain("not trusted"); expect(factories.store).toHaveBeenCalledTimes(2);
});

it.each([5, 1])("requires human browser decisions at level %i without smart-review inference", async level => {
  const requests: any[] = [], review = vi.fn(async () => ({ risk: "low" as const, reason: "fixture" }));
  const gate = new ApprovalGate({ level: level as 1 | 5, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: true, grant: "category" }); } });
  gate.setRiskReviewer({ enabled: () => true, review }); deps.approval.approvals = gate;
  run.mockImplementationOnce(async () => {
    for (const category of ["browser_commit", "browser_offsite"] as const) await gate.request({ sessionId: ctx.sessionId, tool: "browser.click", category, reason: "ordinary", affectedResources: ["fixture.test"] });
    return { completed: 2, hash: "a".repeat(64), text: "ordinary", untrusted: true };
  });
  expect((await createScenarioConsumer(deps).execute("replay ordinary", ctx, ui())).ok).toBe(true);
  expect(requests.map(r => r.category)).toEqual(["browser_commit", "browser_offsite"]);
  expect(requests.every(r => r.oneShot && r.askEveryLevel)).toBe(true); expect(review).not.toHaveBeenCalled(); expect(gate.sessionGrants(ctx.sessionId)).toEqual({ categories: [], shapes: [] });
});
it("does not add approval questions for ordinary admitted navigation or change unrelated callers", async () => {
  const emit = vi.fn(), gate = new ApprovalGate({ level: 5, emit }); deps.approval.approvals = gate;
  expect((await createScenarioConsumer(deps).execute("replay ordinary", ctx, ui())).ok).toBe(true); expect(emit).not.toHaveBeenCalled();
  expect((await gate.request({ sessionId: ctx.sessionId, tool: "browser.click", category: "browser_commit", reason: "ordinary standalone" })).approved).toBe(true); expect(emit).not.toHaveBeenCalled();
});

it("shows the check in replay preflight and the numbered outcome", async () => {
  const check = { kind: "check", target: { role: "checkbox", name: "Salvato" }, state: "checked" };
  store.get.mockResolvedValueOnce({ scenario: { ...scenario(), steps: [check] }, hash: "x", trusted: true });
  run.mockResolvedValueOnce({ completed: 1, checks: ["passo 1: verifica superata"], text: "page", hash: "x" });
  const result = await createScenarioConsumer(deps).execute("replay ordinary", ctx, ui());
  expect(present.mock.calls[0]![0]).toBe('ordinary · x\n1 steps\n1. check checkbox "Salvato" checked\nProject: ' + root +
    '\nSites: \nContent trust does not approve subsequent actions.');
  expect(result.text).toContain("passo 1: verifica superata");
});

it("stops before trust, input or actions when a choice matches a secret", async () => {
  const input = ui(), consumer = createScenarioConsumer(deps);
  store.get.mockResolvedValueOnce({ scenario: { ...scenario(), params: [
    { name: "qty", type: "integer", secret: false },
    { name: "private_name", type: "enum", secret: false, values: ["SECRET_SENTINEL"] },
  ] }, hash: "x", trusted: false });
  expect(await consumer.execute("replay ordinary", ctx, input)).toEqual({ ok: false,
    text: "Cannot use this scenario because a list value matches confidential data. Ask the human to review the list." });
  expect(store.trust).not.toHaveBeenCalled();
  expect(input.requestParameter).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
  expect(deps.onDispatch).not.toHaveBeenCalled();
  expect((await consumer.execute("replay ordinary", ctx, input)).ok).toBe(true);
});
it("keeps known credentials out of enum choices while delivering normal constraints", async () => {
  const consumer = createScenarioConsumer(deps);
  const input = ui();
  await consumer.execute("replay ordinary", ctx, input);
  const { requestParameter } = factories.replay.mock.calls[0]![0];
  const p = { name: "unit", secret: false, type: "enum", values: ["pz", "kg"] };
  expect(() => requestParameter({ ...p, values: ["SECRET_SENTINEL"] }, ctx.signal)).toThrow();
  expect(input.requestParameter).not.toHaveBeenCalled();
  await requestParameter(p, ctx.signal);
  expect(input.requestParameter).toHaveBeenCalledWith(p, ctx.signal, deps.maskOutput);
});

it("refuses confidential text before trust or browser and shows normal text only in preview", async () => {
  const consumer = createScenarioConsumer(deps);
  const backend = vi.spyOn(deps, "backend");
  for (const text of ["SECRET_SENTINEL", "Ordine salvato"]) {
    store.get.mockResolvedValueOnce({ scenario: { ...scenario(), steps: [{ kind: "text", text }] }, hash: "x", trusted: false });
    const result = await consumer.execute("replay ordinary", ctx, ui());
    if (text === "SECRET_SENTINEL") {
      expect(result.text).toContain("confidential data");
      expect(backend).not.toHaveBeenCalled();
      expect(store.trust).not.toHaveBeenCalled();
      expect(present).not.toHaveBeenCalled();
    } else {
      expect(result.ok).toBe(true);
      expect(present.mock.calls[0]![0]).toContain('1. text "Ordine salvato"');
      expect(result.text).not.toContain("Ordinary page");
    }
  }
});

it("rejects a swapped import source when confirmation returns", async () => {
  store.save.mockImplementationOnce(async (_raw: string, _ctx: ToolContext, source: { present(text: string): void; verify(): Promise<void> }) => {
    source.present("changed step");
    io.lstat.mockResolvedValue(info(2n));
    await source.verify();
    return { name: "ordinary", hash: "b".repeat(64) };
  });
  const result = await createScenarioConsumer(deps).execute("save flow.json", ctx, ui());
  expect(present).toHaveBeenCalledWith("changed step");
  expect(result.ok).toBe(false);
  expect(store.forgetTrust).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

it("does not save known credentials as text literals", async () => {
  const consumer = createScenarioConsumer(deps);
  for (const text of ["SECRET_SENTINEL", "Ordine salvato"]) {
    io.read.mockResolvedValueOnce(Buffer.from(JSON.stringify({ ...scenario(), steps: [{ kind: "text", text }] })));
    const result = await consumer.execute("save flow.json", ctx, ui());
    if (text === "SECRET_SENTINEL") {
      expect(result.text).toContain("confidential data");
      expect(store.save).not.toHaveBeenCalled();
    } else expect(result.ok).toBe(true);
  }
});

it("blocks confidential value before save and replay, reports only outcomes for ordinary fields", async () => {
  const consumer = createScenarioConsumer(deps);
  const backend = vi.spyOn(deps, "backend");
  for (const value of ["SECRET_SENTINEL", "Ordinary literal"]) {
    const flow = { ...scenario(), steps: [{ kind: "value", target: { role: "textbox", name: "City" }, value }] };
    io.read.mockResolvedValueOnce(Buffer.from(JSON.stringify(flow)));
    const saved = await consumer.execute("save flow.json", ctx, ui());
    store.get.mockResolvedValueOnce({ scenario: flow, hash: "x", trusted: false });
    const result = await consumer.execute("replay ordinary", ctx, ui());
    if (value === "SECRET_SENTINEL") {
      expect(saved.text).toBe("dati riservati");
      expect(result.text).toBe("dati riservati");
      expect(backend).not.toHaveBeenCalled();
      expect(store.save).not.toHaveBeenCalled();
      expect(store.trust).not.toHaveBeenCalled();
    } else {
      expect(saved.ok && result.ok).toBe(true);
      expect(result.text).not.toContain("Ordinary");
      expect(JSON.stringify(present.mock.calls)).not.toContain(value);
    }
  }
});
it("explains an uncertain browser exit without echoing details and permits a fresh replay", async () => {
  const consumer = createScenarioConsumer(deps);
  const error = new BrowserShutdownUncertainError();
  error.message += " SECRET_SENTINEL";
  run.mockRejectedValueOnce(error);
  const result = await consumer.execute("replay ordinary", ctx, ui());
  expect(result.ok).toBe(false);
  expect(result.text).toMatch(/browser.*retry/i);
  expect(result.text).not.toContain("SECRET_SENTINEL");
  expect((await consumer.execute("replay ordinary", ctx, ui())).ok).toBe(true);
});
