/** Simulated: real runtime turn service and FIFO; in-memory session/consumer dependencies. */
import { AsyncLocalStorage } from "node:async_hooks";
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
const session = () => createEmptySessionState({ id: "ordinary", workingDir: "D:/project with spaces città/subproject" });
beforeEach(() => {
  config = { browser: { scenarios: { enabled: true } } } as AtomicAgentConfig;
  vi.spyOn(configModule, "getConfig").mockImplementation(() => config);
  controller = new TurnController();
  const row = session();
  deps = {
    sessions: { sessionStore: { load: vi.fn(() => row), beginTurn: vi.fn(() => true), releaseTurn: vi.fn(() => true), save: vi.fn() }, turnContext: new AsyncLocalStorage(), turnRequests: new Map() },
    execution: { turnController: controller }, inference: {}, traces: {}, telemetry: {}, state: prepareRuntimeTurnState(), lifecycle: { isShutdown: () => false }, logger: {},
    scenarioConsumer: { execute: vi.fn(async () => ({ ok: true, text: "ordinary" })) }, scenarioApprovals: { clearSessionGrants: vi.fn(), clearUntrustedContent: vi.fn() },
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
