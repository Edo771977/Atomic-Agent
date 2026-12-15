/** Simulated: real runtime turn service and FIFO; in-memory session/consumer dependencies. */
import { createRuntimeScenarioConsumer } from "./composition/runtime-tool-catalog.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { resolve } from "node:path";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import * as configModule from "../config/index.js";
import type { AtomicAgentConfig } from "../config/index.js";
import { createEmptySessionState } from "../session/index.js";
import { createRuntimeTurnService, prepareRuntimeTurnState, type RuntimeTurnDependencies } from "./composition/runtime-turn-service.js";
import { TurnController } from "./turn-controller.js";
import { currentBrowserScope } from "../tools/browser/browser-run-scope.js";
import { approvalActors } from "../approval/approval-actors.js";
let config: AtomicAgentConfig, deps: RuntimeTurnDependencies, controller: TurnController;
const ui = { present: vi.fn(), requestParameter: vi.fn(async () => null) };
const session = () => createEmptySessionState({ id: "ordinary", workingDir: resolve("project with spaces città", "subproject") });
beforeEach(() => {
  config = { browser: { scenarios: { enabled: true } } } as AtomicAgentConfig;
  vi.spyOn(configModule, "getConfig").mockImplementation(() => config);
  controller = new TurnController();
  const row = session();
  deps = {
    sessions: { sessionStore: { load: vi.fn(() => row), beginTurn: vi.fn(() => true), releaseTurn: vi.fn(() => true), save: vi.fn() }, turnContext: new AsyncLocalStorage(), turnRequests: new Map() },
    execution: { turnController: controller }, inference: {}, traces: {}, telemetry: {}, state: prepareRuntimeTurnState(), lifecycle: { isShutdown: () => false }, logger: {},
    scenarioConsumer: { execute: vi.fn(async () => ({ ok: true, text: "ordinary" })) }, scenarioApprovals: { isolateSessionGrants: vi.fn(() => () => {}) },
  } as unknown as RuntimeTurnDependencies;
});
afterEach(() => vi.restoreAllMocks());
it("keeps default/off parity with zero session/store/queue/consumer access", async () => {
  config.browser.scenarios!.enabled = false;
  const queue = vi.spyOn(controller, "enqueue");
  const result = await createRuntimeTurnService(config, deps).runScenario(session(), "list", ui, new AbortController().signal);
  expect(result.text).toContain("browser.scenarios.enabled"); expect(queue).not.toHaveBeenCalled(); expect(deps.sessions.sessionStore.load).not.toHaveBeenCalled(); expect(deps.scenarioConsumer!.execute).not.toHaveBeenCalled();
});
it("uses the session FIFO exactly once, fresh session, scoped browser/events/approvals and no inference", async () => {
  const row = deps.sessions.sessionStore.load("ordinary")!;
  const queue = vi.spyOn(controller, "enqueue");
  const execute = vi.spyOn(deps.scenarioConsumer!, "execute").mockImplementation(async (_command, ctx) => {
    expect(controller.isBusy(row.id)).toBe(true); expect(deps.sessions.turnContext.getStore()?.sessionId).toBe(row.id);
    expect(currentBrowserScope()).toMatchObject({ sessionId: row.id, attended: true }); expect(approvalActors.getStore()?.sessionId).toBe(row.id);
    expect(ctx.workingDir).toBe(row.workingDir); return { ok: true, text: "ordinary" };
  });
  const result = await createRuntimeTurnService(config, deps).runScenario(row, "list", ui, new AbortController().signal);
  expect(result.ok).toBe(true); expect(execute).toHaveBeenCalledTimes(1); expect(queue).toHaveBeenCalledTimes(1); expect(controller.isBusy(row.id)).toBe(false); expect(deps.state.turnsInFlight.size).toBe(0);
  expect(execute.mock.calls[0]?.[3]).toBe(row.birthId);
  expect(deps.sessions.sessionStore.releaseTurn).toHaveBeenCalledTimes(1); expect(deps.sessions.turnContext.getStore()).toBeUndefined();
});
it("cancels a waiting scenario without dispatch and retains FIFO ownership", async () => {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const first = controller.enqueue({ sessionId: "ordinary", origin: "tui", run: () => waiting }); await Promise.resolve();
  const abort = new AbortController(), row = deps.sessions.sessionStore.load("ordinary")!;
  const pending = createRuntimeTurnService(config, deps).runScenario(row, "replay ordinary", ui, abort.signal);
  abort.abort(); await expect(pending).rejects.toThrow(); expect(deps.scenarioConsumer!.execute).not.toHaveBeenCalled();
  release(); await first; expect(controller.isBusy(row.id)).toBe(false);
});
it.each(["throw", "abort"])("cleans up turn ownership after %s and accepts the next human operation", async mode => {
  const row = deps.sessions.sessionStore.load("ordinary")!, abort = new AbortController();
  vi.spyOn(deps.scenarioConsumer!, "execute").mockImplementationOnce(async () => { if (mode === "abort") abort.abort(); throw Error("fixture"); });
  const service = createRuntimeTurnService(config, deps);
  await expect(service.runScenario(row, "replay ordinary", ui, abort.signal)).rejects.toThrow();
  expect(deps.state.turnsInFlight.size).toBe(0); expect(controller.isBusy(row.id)).toBe(false); expect(deps.sessions.sessionStore.releaseTurn).toHaveBeenCalledTimes(1);
  expect((await service.runScenario(row, "list", ui, new AbortController().signal)).ok).toBe(true);
});
it("rejects stale session births before dispatch and permits a fresh ordinary session", async () => {
  const current = deps.sessions.sessionStore.load("ordinary")!, stale = { ...current, birthId: "different-birth" };
  const service = createRuntimeTurnService(config, deps);
  await expect(service.runScenario(stale, "list", ui, new AbortController().signal)).rejects.toThrow(/session/i); expect(deps.scenarioConsumer!.execute).not.toHaveBeenCalled();
  expect((await service.runScenario(current, "list", ui, new AbortController().signal)).ok).toBe(true);
});
it("does not leak in-flight ownership if the native session mark throws", async () => {
  const row = deps.sessions.sessionStore.load("ordinary")!;
  vi.spyOn(deps.sessions.sessionStore, "beginTurn").mockImplementation(() => { throw Error("fixture mark unavailable"); });
  await expect(createRuntimeTurnService(config, deps).runScenario(row, "list", ui, new AbortController().signal)).rejects.toThrow();
  expect(deps.state.turnsInFlight.size).toBe(0); expect(controller.isBusy(row.id)).toBe(false); expect(deps.scenarioConsumer!.execute).not.toHaveBeenCalled();
});

it.each(["list", "replay ordinary", "throw", "abort"])("preserves pre-existing session permissions exactly across %s", async mode => {
  const { ApprovalGate } = await import("../approval/approval-gate.js");
  const requests: any[] = [];
  const gate = new ApprovalGate({ level: 1, emit: request => { requests.push(request); gate.resolve({ approvalId: request.approvalId, approved: true, grant: "category" }); } });
  const row = deps.sessions.sessionStore.load("ordinary")!, abort = new AbortController();
  for (const category of ["shell", "fs_write_workspace"] as const) await gate.request({ sessionId: row.id, tool: category === "shell" ? "os.shell.run" : "os.fs.write", category, reason: "before" });
  gate.readScopeGrants.widen(row.id, row.workingDir);
  const before = gate.sessionGrants(row.id), roots = [...gate.readScopeGrants.rootsFor(row.id)];
  expect(before.categories).toEqual(["shell", "fs_write_workspace"]); requests.length = 0;
  deps.scenarioApprovals = gate;
  vi.spyOn(deps.scenarioConsumer!, "execute").mockImplementation(async () => {
    expect(gate.sessionGrants(row.id)).toEqual({ categories: [], shapes: [] }); expect(gate.readScopeGrants.rootsFor(row.id)).toEqual([]);
    await gate.request({ sessionId: row.id, tool: "browser.navigate", category: "browser_offsite", reason: "inside", affectedResources: ["fixture.test"] });
    expect(gate.sessionGrants(row.id).sites).toEqual([{ category: "browser_offsite", host: "fixture.test" }]);
    if (mode === "abort") abort.abort(); if (mode === "throw" || mode === "abort") throw Error("fixture");
    return { ok: true, text: "ordinary" };
  });
  const pending = createRuntimeTurnService(config, deps).runScenario(row, mode, ui, abort.signal);
  if (mode === "throw" || mode === "abort") await expect(pending).rejects.toThrow(); else expect((await pending).ok).toBe(true);
  expect(gate.sessionGrants(row.id)).toEqual(before); expect(gate.readScopeGrants.rootsFor(row.id)).toEqual(roots);
  requests.length = 0;
  for (const category of ["shell", "fs_write_workspace"] as const) expect((await gate.request({ sessionId: row.id, tool: category === "shell" ? "os.shell.run" : "os.fs.write", category, reason: "after" })).approved).toBe(true);
  expect(requests).toEqual([]);
  await gate.request({ sessionId: row.id, tool: "browser.navigate", category: "browser_offsite", reason: "after", affectedResources: ["fixture.test"] }); expect(requests).toHaveLength(1);
});

it("restores prior denials, scoped grants and write-turn receipts without touching another session", async () => {
  const fs = await import("node:fs"), { join } = await import("node:path"), { ApprovalGate } = await import("../approval/approval-gate.js");
  vi.spyOn(fs.realpathSync, "native").mockImplementation(path => String(path));
  let allow = false;
  const gate = new ApprovalGate({ level: 1, emit: request => gate.resolve({ approvalId: request.approvalId, approved: allow, grant: request.tool === "os.fs.write" ? "turn" : "category" }) });
  const row = deps.sessions.sessionStore.load("ordinary")!, abort = new AbortController();
  const denied = { sessionId: row.id, tool: "fixture.denied", category: "other" as const, reason: "before" };
  expect((await gate.request(denied)).approved).toBe(false); allow = true;
  const write = { sessionId: row.id, tool: "os.fs.write", category: "fs_write_workspace" as const, reason: "ordinary", workdir: row.workingDir, targetPaths: [join(row.workingDir, "ordinary.txt")] };
  const close = gate.turnWrites.begin(row.id, row.workingDir);
  await gate.request(write); const receipt = gate.turnWrites.receipt(write); expect(receipt()).toBe(true);
  await gate.request({ sessionId: "another", tool: "os.shell.run", category: "shell", reason: "ordinary" }); const other = gate.sessionGrants("another");
  deps.scenarioApprovals = gate; deps.turnWriteGrants = gate.turnWrites;
  vi.spyOn(deps.scenarioConsumer!, "execute").mockImplementation(async () => {
    expect((await gate.request(denied)).approved).toBe(true); expect(receipt()).toBe(false);
    expect(gate.sessionGrants("another")).toEqual(other); abort.abort(); throw Error("fixture abort");
  });
  try {
    await expect(createRuntimeTurnService(config, deps).runScenario(row, "replay ordinary", ui, abort.signal)).rejects.toThrow();
    expect(receipt()).toBe(true); expect((await gate.request(denied)).approved).toBe(false); expect(gate.sessionGrants("another")).toEqual(other);
  } finally { close(); }
});

it("runs repeated factory-owned deferred operations without writing a chat or losing birth identity", async () => {
  const { createRuntimeSessionFactories } = await import("./composition/runtime-session-services.js");
  const factories = createRuntimeSessionFactories("D:/ordinary project", { save: vi.fn() }, vi.fn(() => null));
  const row = factories.createSession({ persist: false });
  vi.spyOn(deps.sessions.sessionStore, "load").mockReturnValue(null);
  deps.sessions.ownsDeferredSession = factories.ownsDeferredSession;
  deps.sessions.sessionStore.canAcceptSessionBirth = vi.fn(() => true);
  const service = createRuntimeTurnService(config, deps);
  for (const command of ["list", "trust ordinary", "replay ordinary"]) expect((await service.runScenario(row, command, ui, new AbortController().signal)).ok).toBe(true);
  expect(deps.sessions.sessionStore.save).not.toHaveBeenCalled(); expect(deps.sessions.sessionStore.beginTurn).not.toHaveBeenCalled(); expect(deps.sessions.sessionStore.releaseTurn).not.toHaveBeenCalled();
  expect(vi.mocked(deps.scenarioConsumer!.execute).mock.calls.every(call => call[1].sessionId === row.id && call[3] === row.birthId)).toBe(true);
  await expect(service.runScenario({ ...row }, "list", ui, new AbortController().signal)).rejects.toThrow(/session/i);
  deps.sessions.sessionStore.canAcceptSessionBirth = vi.fn(() => false);
  await expect(service.runScenario(row, "list", ui, new AbortController().signal)).rejects.toThrow(/session/i);
});
it("deferred ownership pins the actual object and original birth, not copied metadata", async () => {
  const { createRuntimeSessionFactories } = await import("./composition/runtime-session-services.js");
  const factories = createRuntimeSessionFactories("D:/ordinary project", { save: vi.fn() }, vi.fn(() => null));
  const row = factories.createSession({ persist: false });
  expect(factories.ownsDeferredSession(row)).toBe(true); expect(factories.ownsDeferredSession({ ...row })).toBe(false);
  const id = row.id, birth = row.birthId;
  row.id = "another"; expect(factories.ownsDeferredSession(row)).toBe(false); row.id = id;
  row.birthId = "different"; expect(factories.ownsDeferredSession(row)).toBe(false); row.birthId = birth;
  row.turnCount = 1; expect(factories.ownsDeferredSession(row)).toBe(false);
});

it("does not treat an unreadable stored row as a new deferred session", async () => {
  const { SessionStore } = await import("../session/session-store.js");
  const get = vi.fn<() => unknown>(() => undefined), admit = vi.fn(() => true);
  const store = Object.assign(Object.create(SessionStore.prototype), { selectStmt: { get }, acceptSessionBirth: admit }) as InstanceType<typeof SessionStore>;
  const row = session(); expect(store.canAcceptSessionBirth(row)).toBe(true);
  get.mockReturnValue({ payload: "unreadable fixture" }); admit.mockClear();
  expect(store.canAcceptSessionBirth(row)).toBe(false); expect(admit).not.toHaveBeenCalled();
});

it.each(["session", "all"])("does not resurrect permissions explicitly revoked during isolation (%s)", async mode => {
  const fs = await import("node:fs"), { join } = await import("node:path"), { ApprovalGate } = await import("../approval/approval-gate.js");
  vi.spyOn(fs.realpathSync, "native").mockImplementation(path => String(path));
  const gate = new ApprovalGate({ level: 1, emit: request => gate.resolve({ approvalId: request.approvalId, approved: true, grant: request.tool === "os.fs.write" ? "turn" : "category" }) });
  const row = session(), close = gate.turnWrites.begin(row.id, row.workingDir);
  const write = { sessionId: row.id, tool: "os.fs.write", category: "fs_write_workspace" as const, reason: "ordinary", workdir: row.workingDir, targetPaths: [join(row.workingDir, "ordinary.txt")] };
  try {
    await gate.request({ sessionId: row.id, tool: "os.shell.run", category: "shell", reason: "ordinary" }); await gate.request(write);
    gate.readScopeGrants.widen(row.id, row.workingDir); const receipt = gate.turnWrites.receipt(write); expect(receipt()).toBe(true);
    const restore = gate.isolateSessionGrants(row.id);
    // Same sequence as the human leaving the chat while its scenario unwinds.
    gate.clearSessionGrants(mode === "session" ? row.id : undefined); restore();
    expect(gate.sessionGrants(row.id)).toEqual({ categories: [], shapes: [] }); expect(gate.readScopeGrants.rootsFor(row.id)).toEqual([]); expect(receipt()).toBe(false);
  } finally { close(); }
});

it.each([[false, false], [false, true], [true, false], [true, true]])(
  "turn and composed consumer read live scenario state, boot=%s after reload=%s", async (boot, enabled) => {
    config.browser.scenarios!.enabled = boot;
    const startup = config;
    const stateDir = resolve("fixture");
    Object.assign(startup, { paths: { stateDir, localModelsDataDir: stateDir, userConfigFile: resolve("fixture/config.json") } });
    const consumer = createRuntimeScenarioConsumer(startup, {} as never, {} as never, {} as never);
    const service = createRuntimeTurnService(startup, deps);
    config = { ...startup, browser: { ...startup.browser, scenarios: { enabled } },
      memory: { notes: { enabled: true } } } as AtomicAgentConfig;
    const signal = new AbortController().signal;
    expect((await service.runScenario(deps.sessions.sessionStore.load("ordinary")!, "list", ui, signal)).ok).toBe(enabled);
    expect(deps.scenarioConsumer!.execute).toHaveBeenCalledTimes(enabled ? 1 : 0);
    // Stop at syntax validation to exercise the real gate without any I/O.
    const result = await consumer.execute("", { signal, workingDir: stateDir, sessionId: "ordinary", stepIndex: 0 }, ui);
    expect(result.text).toContain(enabled ? "Usage:" : "browser.scenarios.enabled");
  },
);
