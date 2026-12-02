import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, resetConfigCache } from "../../config/index.js";
import type { AtomicAgentConfig } from "../../config/index.js";
import { TaskStore } from "../../tasks/task-store.js";
import { FileTriggerManager } from "../../scheduler/file-trigger-manager.js";
import { triggerConfig } from "../../scheduler/file-trigger-test-helpers.js";
import type { TaskRunnerRuntime } from "../../tasks/task-runner.js";
import { createEmptySessionState, type SessionState } from "../../session/index.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { StructuredLogger, type LogRecord } from "../../tracing/structured-logger.js";
import { AgentMetrics } from "../../tracing/agent-metrics.js";
import { MetricsCollector } from "../../tracing/metrics-collector.js";
import { createRuntimeKeepAwake, createRuntimeScheduler, createRuntimeTaskRunner, createRuntimeTaskStores } from "./runtime-task-services.js";
import { createRuntimeSessionFactories } from "./runtime-session-services.js";
import { createSessionProviderPolicy } from "../session-provider-policy.js";
import { runWithProviderPolicy } from "../../llm/provider-policy.js";
import { enablePushNotifications } from "../../notifications/index.js";
import { TurnController } from "../turn-controller.js";
import { makeProviderPolicy, toProviderPolicyStamp } from "../../llm/provider-policy.js";

let dir: string;
let config: AtomicAgentConfig;
let prior: string | undefined;
let stores: ReturnType<typeof createRuntimeTaskStores> | undefined;
let scheduler: ReturnType<typeof createRuntimeScheduler>;
const records: LogRecord[] = [];
const logger = new StructuredLogger({ level: "debug", sinks: [(record) => records.push(record)] });
const metrics = new AgentMetrics(new MetricsCollector({ sinks: [] }));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atomic-task-composition-"));
  prior = process.env.ATOMIC_AGENT_STATE_DIR; process.env.ATOMIC_AGENT_STATE_DIR = dir;
  resetConfigCache(); config = loadConfig(); config.paths.tasksDbFile = join(dir, "tasks.sqlite");
  config.tasks.enabled = true; config.tasks.agentToolsEnabled = true;
  config.tasks.runOnCreate = false; config.tasks.schedulerEnabled = true;
  stores = undefined; scheduler = null; records.length = 0;
});
afterEach(async () => {
  await scheduler?.stop(); stores?.taskStore.close(); vi.restoreAllMocks(); vi.useRealTimers();
  if (prior === undefined) delete process.env.ATOMIC_AGENT_STATE_DIR; else process.env.ATOMIC_AGENT_STATE_DIR = prior;
  resetConfigCache(); rmSync(dir, { recursive: true, force: true });
});
function runnerFixture(runTurn: TaskRunnerRuntime["runTurn"] = async (session) => ({ session, reason: "reply", stepCount: 1 })) {
  stores ??= createRuntimeTaskStores({ config, logger });
  const sessions = new Map<string, SessionState>();
  const saved: SessionState[] = [];
  const createSession = (input?: { metadata?: Record<string, unknown>; persist?: boolean }) => {
    const state = createEmptySessionState({ id: `task-session-${sessions.size}`, workingDir: dir, metadata: input?.metadata });
    sessions.set(state.id, state); return state;
  };
  const toolRegistry = new ToolRegistry();
  const resolveTelegram = vi.fn(() => null);
  const runner = createRuntimeTaskRunner({ config, ...stores, runTurn, sessionStore: { load: (id) => sessions.get(id) ?? null, save: (state) => { sessions.set(state.id, state); saved.push(state); return true; }, readTurnProgress: () => null, clearTurnProgress: () => {} }, createSession, toolRegistry, resolveTelegram, logger, metrics });
  return { runner, sessions, saved, toolRegistry, resolveTelegram };
}

describe("runtime task service phases", () => {
  it("keeps a file task's stored read taint while waiting for the W2.1 turn lock", async () => {
    config.projects.constraints = { [join(dir, "restricted")]: { allowedProviders: ["local-llama"] } };
    const controller = new TurnController();
    let release!: () => void;
    let ran = false;
    const owner = controller.enqueue({ sessionId: "bound-file-chat", origin: "http", run: () => new Promise<void>(done => { release = done; }) });
    await new Promise<void>(done => setImmediate(done));
    const t = runnerFixture((session, _message, options) => controller.enqueue({
      sessionId: session.id, origin: options?.origin ?? "scheduler", signal: options?.signal,
      run: async () => {
        ran = true;
        expect(session.metadata?.providerReadTaint).toEqual(stamp);
        expect(policy.effectivePolicyForSession(session.id)?.allows("openai")).toBe(false);
        expect(policy.effectivePolicyForSession(session.id)?.allows("local-llama")).toBe(true);
        return { session, reason: "reply" as const, stepCount: 1 };
      },
    }));
    const stamp = toProviderPolicyStamp(makeProviderPolicy({ key: "restricted", allowedProviders: ["local-llama"], matchedDir: dir }));
    const bound = createEmptySessionState({ id: "bound-file-chat", workingDir: dir, metadata: { providerReadTaint: stamp } });
    t.sessions.set(bound.id, bound);
    const policy = createSessionProviderPolicy({ readConfig: () => config, loadSession: id => t.sessions.get(id) ?? null });
    const task = t.runner.createFileTrigger("tainted-event", { sessionId: bound.id, userMessage: "file content", origin: "scheduler", triggerSource: "file", maxAttempts: 1 })!;
    const running = t.runner.runOne(task.id);
    await new Promise<void>(done => setImmediate(done));
    expect(ran).toBe(false);
    release();
    await owner;
    const finished = await running;
    expect(finished?.status, finished?.lastError ?? JSON.stringify(records)).toBe("completed");
    expect(ran).toBe(true);
    expect(t.runner.createFileTrigger("tainted-event", { sessionId: bound.id, userMessage: "file content", origin: "scheduler", triggerSource: "file", maxAttempts: 1 })).toBeNull();
  });
  it("constructs durable stores even with tasks disabled and recovers interrupted claims before a runner exists", () => {
    const old = new TaskStore({ dbFile: config.paths.tasksDbFile });
    const task = old.create({ userMessage: "orphan", origin: "cli", maxAttempts: 2 });
    old.markRunning(task.id, Date.now() - config.tasks.staleAfterMs - 1); old.close();
    config.tasks.enabled = false;
    stores = createRuntimeTaskStores({ config, logger });
    expect(stores.taskStore.get(task.id)?.status).toBe("pending");
    expect(records).toMatchObject([{ message: "tasks left running by a stopped agent put back to pending", context: { count: 1, taskIds: task.id } }]);
    stores.webhookSessionStore.set("wake", "session-live");
    expect(JSON.parse(readFileSync(join(dir, "webhook-sessions.json"), "utf8"))).toEqual({ wake: "session-live" });
  });

  it("continues boot when interrupted-task recovery fails", () => {
    vi.spyOn(TaskStore.prototype, "recoverInterrupted").mockImplementation(() => {
      throw new Error("recovery busy");
    });
    stores = createRuntimeTaskStores({ config, logger });
    expect(records).toMatchObject([{
      message: "could not recover tasks left running; continuing",
      context: { error: "recovery busy" },
    }]);
    expect(stores.taskStore.list()).toEqual([]);
  });

  it("does not log recovery when nothing was stale", () => {
    stores = createRuntimeTaskStores({ config, logger });
    expect(records).toEqual([]);
  });

  it("connects the finished runTurn, creates/saves task sessions and forwards defaults, cancellation and reporting hooks", async () => {
    const calls: Parameters<TaskRunnerRuntime["runTurn"]>[] = [];
    config.agent.maxSteps = 17;
    const fixture = runnerFixture(async (...args) => { calls.push(args); return { session: args[0], reason: "reply", stepCount: 1 }; });
    expect(calls).toEqual([]); expect(fixture.resolveTelegram).not.toHaveBeenCalled();
    const task = fixture.runner.create({ userMessage: "background work", origin: "cli", maxAttempts: 1, notify: "telegram" });
    const controller = new AbortController();
    expect((await fixture.runner.runOne(task.id, controller.signal))?.status).toBe("completed");
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]).toBe("background work");
    expect(calls[0]?.[2]).toMatchObject({ maxSteps: 17, origin: "scheduler", signal: controller.signal, eventHook: expect.any(Function) });
    expect(fixture.saved.length).toBeGreaterThan(0);
    expect(fixture.resolveTelegram).toHaveBeenCalledTimes(1);
    expect(records.some((record) => record.message === "telegram task report skipped: channel not constructed")).toBe(true);
    expect(fixture.toolRegistry.list().map((tool) => tool.name)).toEqual(["tasks.schedule", "tasks.cron", "tasks.list", "tasks.cancel", "tasks.show", "tasks.request_review", "tasks.block", "tasks.comment"]);
  });

  it("routes a notify: push task's report to ntfy, not to Telegram, with push turned on after boot (ATO-1129)", async () => {
    // Boot with push off, then `push on` the way the CLI or desktop does it.
    expect(config.notifications.push.enabled).toBe(false);
    const fixture = runnerFixture(async (session) => ({ session, reason: "reply", stepCount: 1 }));
    const setup = enablePushNotifications();
    const bodies: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response("{}", { status: 200 });
    });
    const task = fixture.runner.create({ userMessage: "nightly build", origin: "cli", maxAttempts: 1, notify: "push" });
    expect((await fixture.runner.runOne(task.id))?.status).toBe("completed");
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(bodies[0]).toMatchObject({ topic: setup.push.topic });
    expect(String(bodies[0]!.title)).toContain("nightly build");
    expect(fixture.resolveTelegram).not.toHaveBeenCalled();
  });

  it.each([{ enabled: false, agentToolsEnabled: true }, { enabled: true, agentToolsEnabled: false }])("gates registration with both task switches: %j", (flags) => {
    Object.assign(config.tasks, flags);
    expect(runnerFixture().toolRegistry.list()).toEqual([]);
  });

  it.each([{ enabled: false, schedulerEnabled: true }, { enabled: true, schedulerEnabled: false }])("does not allocate a scheduler timer when its gate is off: %j", (flags) => {
    Object.assign(config.tasks, flags);
    const { runner } = runnerFixture(); vi.useFakeTimers();
    scheduler = createRuntimeScheduler({ config, taskRunner: runner, logger, metrics });
    expect(scheduler).toBeNull(); expect(vi.getTimerCount()).toBe(0);
  });

  it("constructs the scheduler without starting it; the caller chooses first tick after channel connection", async () => {
    const { runner } = runnerFixture(); vi.useFakeTimers();
    config.tasks.schedulerTickMs = 100; config.tasks.schedulerBatch = 3;
    const due = vi.spyOn(runner, "runDue").mockResolvedValue({ drained: 0, completed: 0, failed: 0, blocked: 0, cancelled: 0, retried: 0, retryPending: 0, nextRetryAt: null });
    scheduler = createRuntimeScheduler({ config, taskRunner: runner, logger, metrics });
    expect(scheduler).not.toBeNull(); expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(200); expect(due).not.toHaveBeenCalled();
    scheduler?.start(); await vi.advanceTimersByTimeAsync(100);
    expect(due).toHaveBeenCalledWith(expect.any(Number), 3, expect.any(AbortSignal));
    await scheduler?.stop(); expect(vi.getTimerCount()).toBe(0);
  });

  it("retries timed-out file trigger creation on the next leading tick and stops retrying after shutdown", async () => {
    const { runner } = runnerFixture(); vi.useFakeTimers();
    config.tasks.schedulerTickMs = 100;
    config.fileTriggers = { inbox: triggerConfig({ path: dir }) };
    vi.spyOn(FileTriggerManager.prototype, "setLeader").mockResolvedValue(undefined);
    const retry = vi.spyOn(FileTriggerManager.prototype, "retry").mockResolvedValue(undefined);
    const sidecar = { tick: vi.fn().mockResolvedValue(undefined) };
    scheduler = createRuntimeScheduler({ config, taskRunner: runner, logger, metrics, sidecars: [sidecar] });
    scheduler!.start(); await vi.advanceTimersByTimeAsync(100);
    expect(retry).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(retry).toHaveBeenCalledOnce();
    expect(sidecar.tick).toHaveBeenCalledOnce();
    await scheduler!.stop(); await vi.advanceTimersByTimeAsync(100);
    expect(retry).toHaveBeenCalledOnce();
  });

  // ATO-416: the desktop's `atag serve` and the TUI share the state dir;
  // only one of them drains due tasks.
  describe("scheduler leadership across processes sharing the state dir", () => {
    const outcome = { drained: 0, completed: 0, failed: 0, blocked: 0, cancelled: 0, retried: 0, retryPending: 0, nextRetryAt: null };
    const wantedTelegram = { hasToken: () => true, state: () => "down" as const };

    it("drains and holds scheduler.lock when it is the only process", async () => {
      const { runner } = runnerFixture(); vi.useFakeTimers();
      config.tasks.schedulerTickMs = 100;
      const due = vi.spyOn(runner, "runDue").mockResolvedValue(outcome);
      scheduler = createRuntimeScheduler({ config, taskRunner: runner, logger, metrics });
      scheduler?.start(); await vi.advanceTimersByTimeAsync(100);
      expect(due).toHaveBeenCalledTimes(1);
      expect(readFileSync(join(dir, "scheduler.lock"), "utf8")).toBe(String(process.pid));
      await scheduler?.stop();
      expect(existsSync(join(dir, "scheduler.lock"))).toBe(false);
    });

    it("stands by while another live process owns the Telegram bot", async () => {
      const { runner } = runnerFixture(); vi.useFakeTimers();
      config.tasks.schedulerTickMs = 100;
      // `process.ppid` is a live pid that is not us: the other app.
      writeFileSync(join(dir, "telegram.lock"), String(process.ppid));
      const due = vi.spyOn(runner, "runDue").mockResolvedValue(outcome);
      scheduler = createRuntimeScheduler({
        config, taskRunner: runner, logger, metrics, resolveTelegram: () => wantedTelegram,
      });
      scheduler?.start(); await vi.advanceTimersByTimeAsync(300);
      expect(due).not.toHaveBeenCalled();
      expect(records.some((r) => r.message === "scheduler: another process runs due tasks; standing by")).toBe(true);
    });

    it("stands by while another live process holds scheduler.lock and Telegram is off here", async () => {
      const { runner } = runnerFixture(); vi.useFakeTimers();
      config.tasks.schedulerTickMs = 100;
      writeFileSync(join(dir, "scheduler.lock"), String(process.ppid));
      const due = vi.spyOn(runner, "runDue").mockResolvedValue(outcome);
      scheduler = createRuntimeScheduler({
        config, taskRunner: runner, logger, metrics,
        resolveTelegram: () => ({ hasToken: () => true, state: () => "disabled" as const }),
      });
      scheduler?.start(); await vi.advanceTimersByTimeAsync(300);
      expect(due).not.toHaveBeenCalled();
      await scheduler?.stop();
      // Not ours: left in place.
      expect(readFileSync(join(dir, "scheduler.lock"), "utf8")).toBe(String(process.ppid));
    });

    it("leads when this process owns the Telegram bot", async () => {
      const { runner } = runnerFixture(); vi.useFakeTimers();
      config.tasks.schedulerTickMs = 100;
      writeFileSync(join(dir, "telegram.lock"), String(process.pid));
      writeFileSync(join(dir, "scheduler.lock"), String(process.ppid));
      const due = vi.spyOn(runner, "runDue").mockResolvedValue(outcome);
      scheduler = createRuntimeScheduler({
        config, taskRunner: runner, logger, metrics, resolveTelegram: () => wantedTelegram,
      });
      scheduler?.start(); await vi.advanceTimersByTimeAsync(100);
      expect(due).toHaveBeenCalledTimes(1);
    });
  });
});

describe("a task scheduled from a constrained session (issue #33)", () => {
  it("serve from ~ with a client working_dir: tasks.schedule { newSession } and tasks.cron keep the client's constraint", async () => {
    stores ??= createRuntimeTaskStores({ config, logger });
    const acme = join(dir, "clienti", "acme");
    const projects = { roots: [], constraints: { [acme]: { allowedProviders: ["local-llama"] } } };
    const sessions = new Map<string, SessionState>();
    const caller = createEmptySessionState({ id: "s-caller", workingDir: acme });
    sessions.set(caller.id, caller);
    const sessionStore = {
      load: (id: string) => sessions.get(id) ?? null,
      save: (state: SessionState) => { sessions.set(state.id, state); return true; },
      readTurnProgress: () => null, clearTurnProgress: () => {},
    };
    // The runtime's own folder is the home directory, outside every constraint.
    const { createSession } = createRuntimeSessionFactories(dir, sessionStore, () => null);
    const providerPolicy = createSessionProviderPolicy({ readConfig: () => ({ projects }), loadSession: (id) => sessions.get(id) ?? null });
    const toolRegistry = new ToolRegistry();
    createRuntimeTaskRunner({
      config, ...stores, runTurn: async (session) => ({ session, reason: "reply", stepCount: 1 }), sessionStore,
      createSession, toolRegistry, resolveTelegram: () => null, logger, metrics, providerPolicy,
    });
    const ctx = { workingDir: acme, sessionId: caller.id, stepIndex: 0, signal: new AbortController().signal };
    const inCallerTurn = <T>(fn: () => T): T => runWithProviderPolicy(providerPolicy.forSessionId(caller.id), fn, { sessionId: caller.id });
    const scheduled = await inCallerTurn(() => toolRegistry.get("tasks.schedule").run({ userMessage: "acme revenue is 1.2M; summarise", newSession: true, inSeconds: 60 }, ctx));
    const cron = await inCallerTurn(() => toolRegistry.get("tasks.cron").run({ userMessage: "acme digest", expression: "0 9 * * *" }, ctx));
    for (const result of [scheduled, cron]) {
      const sessionId = (result.details as { sessionId: string }).sessionId;
      expect(sessionId).not.toBe(caller.id);
      const fresh = sessions.get(sessionId)!;
      expect(fresh.workingDir).toBe(acme);
      expect(providerPolicy.effectivePolicyForSession(sessionId)?.allows("openai")).toBe(false);
      expect(providerPolicy.effectivePolicyForSession(sessionId)?.allows("local-llama")).toBe(true);
    }
  });
});

describe("createRuntimeKeepAwake (ATO-592)", () => {
  it("is off by default and holds no blocker", () => {
    config.tasks.keepAwake = null;
    const ka = createRuntimeKeepAwake({ config, logger });
    expect(ka.mode).toBe("off");
    ka.hold();
    expect(ka.active).toBe(false);
  });

  it("reads the env value the config carries", () => {
    config.tasks.keepAwake = "while-working";
    expect(createRuntimeKeepAwake({ config, logger, platform: "win32" }).mode).toBe("while-working");
  });

  it("rejects the removed always mode: off, with a warning", () => {
    config.tasks.keepAwake = "always";
    expect(createRuntimeKeepAwake({ config, logger, platform: "win32" }).mode).toBe("off");
    const warning = records.find((r) => r.message.startsWith("keep-awake setting ignored"));
    expect(warning).toBeDefined();
    expect(JSON.stringify(warning)).toContain("always was removed");
  });

  it("warns about a malformed value and stays off", () => {
    config.tasks.keepAwake = "forever";
    expect(createRuntimeKeepAwake({ config, logger }).mode).toBe("off");
    expect(records.some((r) => r.message.startsWith("keep-awake setting ignored"))).toBe(true);
  });
});
