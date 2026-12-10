import { TurnWriteGrants } from "../../approval/turn-write-grants.js";
import { forgetPrivacyVault, privacyShieldSessionStats, privacyVaultFor } from "../../privacy/index.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRuntimeMentionInput } from "./runtime-mentions.js";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as configuration from "../../config/index.js";
import * as analytics from "../../analytics/index.js";
import { AnalyticsStateStore, TurnUsageMeter } from "../../analytics/index.js";
import { createEmptySessionState, createFusionWorkerSession, SESSION_TITLE_TIMEOUT_MS, type SessionState } from "../../session/index.js";
import { assistantReplyTurn, userTurn } from "../../session/conversation-turn.js";
import { NO_OPERATOR_WORDS_MARKER, ORIGINAL_REQUEST_BEGIN_MARKER, ORIGINAL_REQUEST_END_MARKER } from "../../prompt/request-section.js";
import type { RunTurnOptions, RunTurnResult } from "../../agent/agent-loop.js";
import type { CompletionResult } from "../../llm/llama-server-client.js";
import { LlamaServerClient } from "../../llm/llama-server-client.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../llm/model-profile.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import { TurnController } from "../turn-controller.js";
import { SteeringInbox } from "../steering-inbox.js";
import { createRuntimeTraces } from "./runtime-traces.js";
import { connectRuntimeProviders } from "./runtime-inference.js";
import { createRuntimeTurnService, prepareRuntimeTurnState, stoppedForMoney, type RuntimeTurnDependencies } from "./runtime-turn-service.js";
import { resolveModelMode } from "../../llm/model-mode.js";
import { resolveLlmConfig } from "../../llm/provider/registry/provider-types.js";
import type { TurnProgress } from "../../session/turn-progress.js";
import { RequestBudgetNotices } from "../request-budget-notices.js";
import { CHANNEL_RESTRICTED_CODE, CHANNEL_RESTRICTED_NOTICE, ChannelRestrictedError, createSessionProviderPolicy } from "../session-provider-policy.js";
import { currentProviderPolicy, currentProviderPolicyFrame, makeProviderPolicy } from "../../llm/provider-policy.js";
import { createSessionReadTaint, READ_TAINT_METADATA_KEY } from "../session-read-taint.js";
import { INTERRUPTED_TURN_ENDING } from "../../session/session-store.js";
import { currentBrowserScope, onBrowserWorkerEnd, runInBrowserScope, type BrowserRunScope } from "../../tools/browser/browser-run-scope.js";
import { TaskRunner, TaskStore } from "../../tasks/index.js";
import { sessionBirthId } from "../../session/session-state.js";
import { buildBoardCardTools } from "../../tools/tasks/tasks-board-card.js";
import { resolveStepGrammar } from "../../agent/step/step-inference.js";
import { buildGrammar, grammarToolNames } from "../../llm/grammar/build-grammar.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../../prompt/tool-descriptors.js";

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("promise not initialized"); };
  let reject: (error: unknown) => void = () => { throw new Error("promise not initialized"); };
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function result(state: SessionState, options: RunTurnOptions): RunTurnResult {
  return {
    session: { ...state, turns: [...state.turns, { kind: "user", text: options.userMessage ?? "request", at: 1 }, { kind: "assistant_reply", text: "answer", at: 2 }] },
    reason: "reply", stepCount: 1,
  };
}

function completion(content = "A title"): CompletionResult {
  return { content, reasoningContent: "", stop: true, truncated: false, timing: { promptMs: 1, predictedMs: 1, promptTokens: 1, predictedTokens: 1 }, cacheHitTokens: 0, slotId: -1, modelId: null };
}

async function flushNaming() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

describe("runtime turn ownership recipes", () => {
  let dir: string;
  let fixture: Awaited<ReturnType<typeof makeFixture>>;
  async function makeFixture() {
    const config = configuration.loadConfig();
    config.agent.nameSessions = false;
    config.tracing.trace.enabled = false;
    vi.spyOn(configuration, "getConfig").mockImplementation(() => config);
    const logger = new StructuredLogger({ level: "debug", sinks: [] });
    const traces = createRuntimeTraces(config, {}, logger);
    const providers = await connectRuntimeProviders(config, logger, { llama: new LlamaServerClient(), modelAlias: null }, { getLiveProfile: () => PLAIN_INSTRUCT_PROFILE, getLiveModelId: () => null });
    const state = prepareRuntimeTurnState();
    const events: string[] = [];
    const rows = new Map<string, SessionState>();
    const turnRequests = new Map<string, string>();
    const turnPreviousReplies = new Map<string, string>();
    const checkpoints: Array<{ state: SessionState; progress: TurnProgress }> = [];
    const sessionStore: RuntimeTurnDependencies["sessions"]["sessionStore"] = {
      save: value => { events.push("save"); rows.set(value.id, value); return true; },
      load: id => rows.get(id) ?? null,
      beginTurn: () => { events.push("begin"); return true; },
      releaseTurn: (id, ending) => {
        events.push(`release:${ending.status}`);
        const existing = rows.get(id);
        if (existing) rows.set(id, { ...existing, ...ending });
        return true;
      },
      finishTurn: value => { events.push("finish"); rows.set(value.id, value); },
      checkpointTurn: (value, progress) => { events.push(`checkpoint:${progress.stepsDone}`); checkpoints.push({ state: value, progress }); return true; },
    };
    const loop = { runTurn: vi.fn(async (value: SessionState, options: RunTurnOptions) => {
      events.push("loop"); expect(traces.turnContext.getStore()?.sessionId).toBe(value.id);
      return result(value, options);
    }) };
    const turnController = new TurnController();
    const steeringInbox = new SteeringInbox();
    let closing = false;
    let stopping = false;
    const deps: RuntimeTurnDependencies = {
      sessions: { sessionStore, turnContext: traces.turnContext, turnRequests, turnPreviousReplies },
      execution: {
        loop, turnController, steeringInbox,
        shellJobs: { endSession: id => { events.push(`shell-session:${id}`); return []; }, endTurn: () => { events.push("shell-turn"); return []; } },
        slotManager: { sideCallSlotId: () => 7, release: id => { events.push(`slot-release:${id}`); } }, llmComplete: async () => completion(),
      },
      inference: { ...providers, fallbackChain: { standingOverrideFor: () => null, setTurnPrimary: () => {} } },
      traces: {
        ensureRecorder: () => { events.push("recorder"); return null; },
        pinSession: () => { events.push("pin"); },
        readContextUsage: () => undefined,
        clearContextUsage: id => { events.push(`clear:${id}`); traces.clearContextUsage(id); },
        releaseSession: id => { events.push(`unpin:${id}`); traces.releaseSession(id); },
      },
      telemetry: { observability: { getAnalytics: () => null }, analyticsStateStore: new AnalyticsStateStore(join(dir, "analytics.json")), turnUsageMeter: new TurnUsageMeter() },
      state, lifecycle: { isShutdown: () => closing, isStopping: () => stopping }, logger,
    };
    const service = createRuntimeTurnService(config, deps);
    return { config, traces, providers, state, events, rows, checkpoints, turnRequests, turnPreviousReplies, sessionStore, loop, turnController, steeringInbox, deps, service, setClosing: (value: boolean) => { closing = value; }, setStopping: (value: boolean) => { stopping = value; } };
  }
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "atomic-runtime-turns-")); fixture = await makeFixture(); });
  afterEach(async () => {
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
    for (const id of fixture.providers.providerRegistry.listIds()) await fixture.providers.providerRegistry.getProvider(id)?.close();
    await rm(dir, { recursive: true, force: true });
  });
  function session(id = "session") { return createEmptySessionState({ id, workingDir: dir }); }


  it.each([false,true])("#1756 closes write grants when the real turn service settles (throw %s)", async fail => {
    const grants=new TurnWriteGrants();
    const service=createRuntimeTurnService(fixture.config,{...fixture.deps,turnWriteGrants:grants});
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState,options:RunTurnOptions)=>{
      expect(grants.active(value.id)).toBe(true);
      expect(grants.grant({sessionId:value.id,tool:"os.fs.write",category:"fs_write_workspace",workdir:dir,targetPaths:[join(dir,"new file.txt")]})).toBe(true);
      if(fail)throw Error("inert turn failure");return result(value,options);
    });
    if(fail)await expect(service.runTurn(session(),"request")).rejects.toThrow("inert turn failure");else await service.runTurn(session(),"request");
    expect(grants.active("session")).toBe(false);
    expect(grants.covers({sessionId:"session",tool:"os.fs.write",category:"fs_write_workspace",workdir:dir,targetPaths:[join(dir,"new file.txt")]})).toBe(false);
  });
  it("#1756 revokes on abort before a blocked turn finishes unwinding",async()=>{
    const grants=new TurnWriteGrants(),controller=new AbortController();let entered!:()=>void,release!:()=>void;
    const started=new Promise<void>(r=>entered=r),unwind=new Promise<void>(r=>release=r);
    const service=createRuntimeTurnService(fixture.config,{...fixture.deps,turnWriteGrants:grants});
    const call={sessionId:"session",tool:"os.fs.write",category:"fs_write_workspace" as const,workdir:dir,targetPaths:[join(dir,"new file.txt")]};
    fixture.loop.runTurn.mockImplementationOnce(async (value:SessionState,options:RunTurnOptions)=>{expect(grants.grant(call)).toBe(true);entered();await unwind;return result(value,options);});
    const pending=service.runTurn(session(),"request",{signal:controller.signal});await started;controller.abort();
    expect(grants.covers(call)).toBe(false);release();await pending;expect(grants.active("session")).toBe(false);
  });
  it.each(["fusion","subagent"] as const)("#1756 never creates a write-grant owner for %s workers",async origin=>{
    const grants=new TurnWriteGrants();const service=createRuntimeTurnService(fixture.config,{...fixture.deps,turnWriteGrants:grants});
    fixture.loop.runTurn.mockImplementationOnce(async(value:SessionState,options:RunTurnOptions)=>{expect(grants.active(value.id)).toBe(false);return result(value,options);});
    await service.runTurn(session(),"worker request",{origin});
  });

  it("supplies the input origin to mention preparation for scheduler and goal rounds", async () => {
    await fixture.service.runTurn(session("scheduled"), "@diff", { origin: "scheduler" });
    await fixture.service.runTurn(session("goal"), "", { goal: { criteria: ["inspect @diff"], maxRounds: 1 } });
    const automatic = fixture.loop.runTurn.mock.calls.map(([, options]) => options);
    expect(automatic.length).toBeGreaterThanOrEqual(2);
    expect(automatic.every(options => options.userMessageOrigin === "runtime")).toBe(true);
    await fixture.service.runTurn(session("person"), "@file", { origin: "tui" });
    expect(fixture.loop.runTurn.mock.lastCall?.[1]).not.toHaveProperty("userMessageOrigin");
  });

  it.each(["tui", "http", "cli"] as const)("expands the first human goal message from %s only", async origin => {
    await writeFile(join(dir, "a.txt"), "HUMAN_GOAL_SOURCE");
    const invoke = vi.fn();
    const prepare = createRuntimeMentionInput({
      registry: { invoke, observeDispatch: vi.fn(), dispatchRefusal: vi.fn() },
      approvals: { ruleDecisionFor: vi.fn(), noteUntrustedContent: vi.fn() },
      readConfig: () => fixture.config,
    });
    const rounds: string[] = [];
    fixture.loop.runTurn.mockImplementation(async (state, options) => {
      rounds.push(await prepare(state, options));
      return result(state, options);
    });
    const service = createRuntimeTurnService(fixture.config, {
      ...fixture.deps, execution: { ...fixture.deps.execution, llmComplete: async () =>
        completion(JSON.stringify({ criteria: [{ index: 1, verdict: "not_met", reason: "inspect @diff" }] })) },
    });
    await service.runTurn(session(), "please read @a.txt", {
      origin, goal: { criteria: ["review @diff"], maxRounds: 2 },
    });
    expect(rounds[0]).toContain("HUMAN_GOAL_SOURCE");
    expect(rounds.slice(1).some(text => text.includes("@diff"))).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("state preparation creates fresh shutdown-shared handles without starting work", () => {
    const next = prepareRuntimeTurnState();
    expect(next.pendingSessionNamings).not.toBe(fixture.state.pendingSessionNamings);
    expect(next.turnsInFlight).not.toBe(fixture.state.turnsInFlight);
    expect(next.pendingSessionNamings.size).toBe(0);
  });

  it("executeTurn is an already-locked seam and preserves final cleanup order", async () => {
    const enqueue = vi.spyOn(fixture.turnController, "enqueue");
    const output = await fixture.service.executeTurn(session(), "request");
    expect(enqueue).not.toHaveBeenCalled();
    expect(output.session.metadata?.llm).toBeDefined();
    expect(fixture.events).toEqual(["recorder", "pin", "begin", "loop", "finish", "shell-turn", "clear:session", "unpin:session"]);
    expect(fixture.turnRequests.size).toBe(0);
    expect(fixture.rows.get("session")).toBe(output.session);
  });

  it("opens budget notices only during the owning turn and closes them on failure", async () => {
    const events: unknown[] = [];
    const reporter = new RequestBudgetNotices((_owner, event) => { events.push(event); });
    fixture.deps.inference.budgetNotices = reporter;
    const scope = { softBound: false, hint: "Metered request.", hintKey: "session:cloud", hintReason: "meter" as const,
      beforeSend() {}, onResponse() {}, finish() {} };
    fixture.loop.runTurn.mockImplementationOnce(async () => {
      reporter.observeScope("cloud", { sessionId: "session", prompt: "hi" }, scope);
      expect(events).toHaveLength(1);
      throw new Error("loop failed");
    });
    await expect(fixture.service.executeTurn(session(), "request")).rejects.toThrow("loop failed");
    reporter.observeScope("cloud", { sessionId: "session", prompt: "background" }, { ...scope, hintReason: "soft" });
    expect(events).toHaveLength(1);
  });

  it("loop budgets retain ceiling/leg distinction, option order and the supplied signal", async () => {
    fixture.config.agent.maxSteps = 10;
    const abort = new AbortController();
    const filter = (name: string) => name !== "os.shell.run";
    await fixture.service.executeTurn(session(), "request", { maxSteps: 17, taskMaxDurationMs: 200, reasoningEffort: "high", maxOutputTokens: 99, reasoningBudgetTokens: 512, toolFilter: filter, signal: abort.signal });
    const options = fixture.loop.runTurn.mock.calls[0]?.[1];
    expect(options).toMatchObject({ maxSteps: 10, taskMaxSteps: 17, taskMaxDurationMs: 200, reasoningEffort: "high", maxOutputTokens: 99, reasoningBudgetTokens: 512, toolFilter: expect.any(Function), signal: abort.signal });
    // The caller's filter still decides; a turn that runs no task also hides the board card tools (ATO-2497).
    expect(options?.toolFilter?.("os.fs.read")).toBe(true);
    expect(options?.toolFilter?.("os.shell.run")).toBe(false);
    expect(options?.toolFilter?.("tasks.comment")).toBe(false);
    expect(Object.keys(options ?? {})).toEqual(["userMessage", "modelModePolicy", "originalRequest", "reasoningEffort", "maxOutputTokens", "reasoningBudgetTokens", "maxSteps", "taskMaxSteps", "taskMaxDurationMs", "toolFilter", "signal", "onStepCheckpoint"]);
    await fixture.service.executeTurn(session("other"), "request");
    expect(fixture.loop.runTurn.mock.calls[1]?.[1]).not.toHaveProperty("taskMaxSteps");
  });

  it("a memoryReadOnly turn (skill eval) reaches the loop with the memory write tools hidden", async () => {
    await fixture.service.executeTurn(session(), "request", { memoryReadOnly: true, toolFilter: (name) => name !== "os.fs.read" });
    const options = fixture.loop.runTurn.mock.calls[0]?.[1];
    expect(options?.memoryReadOnly).toBe(true);
    const filter = options?.toolFilter;
    expect(filter?.("memory.notes.store")).toBe(false);
    expect(filter?.("memory.profile.set")).toBe(false);
    expect(filter?.("memory.notes.recall")).toBe(true);
    expect(filter?.("os.fs.read")).toBe(false);
    await fixture.service.executeTurn(session("other"), "request");
    expect(fixture.loop.runTurn.mock.calls[1]?.[1]).not.toHaveProperty("memoryReadOnly");
  });

  it("hides ask_user from desktop turns and keeps it for the TUI, the CLI and Telegram (ATO-489)", async () => {
    const optionsFor = async (id: string, extra: Parameters<typeof fixture.service.executeTurn>[2]) => {
      await fixture.service.executeTurn(session(id), "request", extra);
      return fixture.loop.runTurn.mock.calls.at(-1)?.[1];
    };
    // The desktop: the sidecar, and an HTTP extensions client without the flag.
    for (const [id, extra] of [
      ["sidecar", { origin: "sidecar" as const }],
      ["desktop-http", { origin: "http" as const, answerChannel: "desktop" as const }],
      ["plain-http", { origin: "http" as const }],
    ] as const) {
      const filter = (await optionsFor(id, extra))?.toolFilter;
      expect(filter, id).toBeDefined();
      expect(filter!("ask_user"), id).toBe(false);
      expect(filter!("fs.read"), id).toBe(true);
    }
    // Surfaces that draw the question card keep it (their filter only
    // hides the board card tools a chat turn never gets, ATO-2497).
    for (const [id, extra] of [
      ["tui", { origin: "tui" as const }],
      ["telegram", { origin: "telegram" as const }],
      ["cli", {}],
      ["declared", { origin: "http" as const, answerChannel: "desktop" as const, questions: true, projectGates: true }],
    ] as const) {
      const filter = (await optionsFor(id, extra))?.toolFilter;
      expect(filter, id).toBeDefined();
      expect(filter!("ask_user"), id).toBe(true);
      expect(filter!("fs.read"), id).toBe(true);
    }
    // A client declaring questions only keeps ask_user; the project tools are its own opt-in.
    const questionsOnly = (await optionsFor("questions-only", { origin: "http", answerChannel: "desktop", questions: true }))?.toolFilter;
    expect(questionsOnly?.("ask_user")).toBe(true);
    // A caller's own filter still applies on a desktop turn.
    const own = await optionsFor("own", { origin: "sidecar", toolFilter: (name) => name !== "fs.write" });
    expect(own?.toolFilter?.("fs.write")).toBe(false);
    expect(own?.toolFilter?.("ask_user")).toBe(false);
    expect(own?.toolFilter?.("fs.read")).toBe(true);
  });

  it("project gates are a per-session capability fixed by the session's first surface (issue #39)", async () => {
    const turn = async (value: SessionState, extra: Parameters<typeof fixture.service.executeTurn>[2]) => {
      const out = await fixture.service.executeTurn(value, "request", extra);
      return { options: fixture.loop.runTurn.mock.calls.at(-1)?.[1], session: out.session };
    };
    // Surfaces that cannot decide a gate: no project tools; the fan-out stays.
    for (const [id, extra] of [
      ["discord", { origin: "discord" as const }],
      ["plain-http", { origin: "http" as const }],
      ["desktop", { origin: "sidecar" as const }],
    ] as const) {
      const { options, session: after } = await turn(session(id), extra);
      expect(options?.toolFilter?.("project.plan"), id).toBe(false);
      expect(options?.toolFilter?.("project.brief"), id).toBe(false);
      expect(options?.toolFilter?.("fusion.delegate"), id).toBe(true);
      expect(after.metadata?.projectGates, id).toBe(false);
    }
    // The TUI and a declaring client keep them.
    const tui = await turn(session("tui"), { origin: "tui" });
    expect(tui.options?.toolFilter?.("project.plan")).toBe(true);
    expect(tui.session.metadata?.projectGates).toBe(true);
    const declared = await turn(session("declared"), { origin: "http", answerChannel: "desktop", questions: true, projectGates: true });
    expect(declared.options?.toolFilter?.("project.plan")).toBe(true);
    // Fixed for the session, so the stable prefix stays: a later turn from
    // another surface keeps the first decision either way.
    const later = await turn(tui.session, { origin: "discord" });
    expect(later.options?.toolFilter?.("project.plan") ?? true).toBe(true);
    expect(later.session.metadata?.projectGates).toBe(true);
    const plain = await turn((await turn(session("p2"), { origin: "http" })).session, { origin: "tui" });
    expect(plain.options?.toolFilter?.("project.plan")).toBe(false);
  });

  it("does not grant a card from an unverified checkpoint", async () => {
    await fixture.service.executeTurn(session("checkpoint"), "request", {
      origin: "scheduler", checkpoint: { taskId: "card" },
    });
    const filter = fixture.loop.runTurn.mock.calls.at(-1)?.[1].toolFilter;
    expect(filter?.("tasks.block")).toBe(false);
  });

  it("only exposes card actions in the actual FIFO-held attempt", async () => {
    const chat = session("board-chat");
    fixture.rows.set(chat.id, chat);
    const birthId = sessionBirthId(chat);
    const store = new TaskStore({
      dbFile: join(dir, "board.sqlite"), boardAttemptsEnabled: true,
      boardSessionIdentity: () => ({ birthId, incognito: false }),
    });
    try {
      const card = store.create({ sessionId: chat.id, origin: "cli", userMessage: "task", maxAttempts: 1 });
      const claimed = store.markRunning(card.id)!;
      const signal = new AbortController().signal;
      const attempt = store.createBoardAttempt(claimed, chat.id, birthId, signal);
      expect(attempt).toBeDefined();
      const checkpoint = { taskId: card.id, resumes: 0, request: "request" };
      const entered = deferred<void>();
      const leave = deferred<void>();
      fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
        entered.resolve();
        await leave.promise;
        return result(value, options);
      });
      const direct = fixture.service.runTurn(chat, "ordinary", { origin: "tui" });
      await entered.promise;
      const task = fixture.service.runTurn(chat, "attested", {
        origin: "scheduler", checkpoint, signal, boardAttempt: attempt!,
        toolFilter: (name) => name !== "tasks.comment",
      });
      const scheduler = fixture.service.runTurn(chat, "checkpoint only", { origin: "scheduler", checkpoint });
      leave.resolve();
      await Promise.all([direct, task, scheduler]);

      const [ordinary, attested, checkpointOnly] = fixture.loop.runTurn.mock.calls.map(([, options]) => options);
      for (const options of [ordinary, checkpointOnly]) {
        for (const name of ["tasks.request_review", "tasks.block", "tasks.comment"]) {
          expect(options?.toolFilter?.(name), name).toBe(false);
        }
        expect(options?.toolFilter?.("tasks.list")).toBe(true);
      }
      expect(attested?.toolFilter?.("tasks.comment")).toBe(false);
      expect(attested?.toolFilter?.("tasks.block")).toBe(true);

      await fixture.service.runTurn(chat, "already spent", { origin: "scheduler", checkpoint, boardAttempt: attempt! });
      expect(fixture.loop.runTurn.mock.calls.at(-1)?.[1].toolFilter?.("tasks.block")).toBe(false);
    } finally { store.close(); }
  });

  it("keeps a display assignee from changing the provider, tool ceiling or task budget", async () => {
    const chat = session("display-assignee");
    fixture.rows.set(chat.id, chat);
    const birthId = sessionBirthId(chat);
    const store = new TaskStore({
      dbFile: join(dir, "assignee.sqlite"),
      boardSessionIdentity: () => ({ birthId, incognito: false }),
    });
    try {
      const runner = new TaskRunner({
        store, runtime: fixture.service, sessionLoader: fixture.sessionStore,
        defaultMaxSteps: 3, enabled: true, runOnCreate: false,
        backoff: { initialMs: 1, maxMs: 5 },
      });
      const card = store.create({
        sessionId: chat.id, origin: "cli", userMessage: "summarize the fixture",
        maxAttempts: 1, maxCostUsd: 0.1, maxDurationMs: 60_000,
      });
      store.updateBoardCard(card.id, { assignee: "review" });
      expect((await runner.runOne(card.id))?.status).toBe("completed");
      const options = fixture.loop.runTurn.mock.calls.at(-1)?.[1];
      expect(options?.providerId).toBeUndefined();
      expect(options?.userMessage).toBe("summarize the fixture");
      expect(options?.taskMaxCostUsd).toBe(0.1);
      expect(options?.taskMaxDurationMs).toBe(60_000);
      expect(options?.toolFilter?.("tasks.request_review")).toBe(false);
    } finally { store.close(); }
  });

  it("refuses a guarded queued turn if its session birth changes before FIFO hand-over", async () => {
    const chat = session("guarded-queued-birth");
    fixture.rows.set(chat.id, chat);
    const birthId = sessionBirthId(chat);
    const store = new TaskStore({
      dbFile: join(dir, "guarded-birth.sqlite"),
      boardSessionIdentity: () => ({ birthId, incognito: false }),
    });
    try {
      const dependency = store.create({ sessionId: chat.id, origin: "cli", userMessage: "first", maxAttempts: 1 });
      const card = store.create({ sessionId: chat.id, origin: "cli", userMessage: "dependent", maxAttempts: 1 });
      const expected = store.boardTarget(card.id, () => true)!;
      store.updateBoardCard(card.id, {}, Date.now(), { expected, allows: () => true, dependencies: { value: [dependency.id] } });
      store.markRunning(dependency.id);
      store.markCompleted(dependency.id);
      const claim = store.markRunning(card.id)!;
      const signal = new AbortController().signal;
      const attempt = store.createBoardAttempt(claim, chat.id, birthId, signal)!;
      const entered = deferred<void>();
      const leave = deferred<void>();
      fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
        entered.resolve();
        await leave.promise;
        return result({ ...value, birthId: "replacement" }, options);
      });
      const human = fixture.service.runTurn(chat, "ordinary", { origin: "tui" });
      await entered.promise;
      const guarded = fixture.service.runTurn(chat, "dependent", {
        origin: "scheduler", signal, boardAttempt: attempt, requireBoardAttempt: true,
      });
      const refused = expect(guarded).rejects.toThrow("task board claim is no longer current");
      leave.resolve();
      await human;
      await refused;
      expect(fixture.loop.runTurn).toHaveBeenCalledTimes(1);
    } finally { store.close(); }
  });

  it("writes the running card through the real runner and FIFO tool handler", async () => {
    const chat = session("runner-board");
    fixture.rows.set(chat.id, chat);
    const birthId = sessionBirthId(chat);
    const store = new TaskStore({
      dbFile: join(dir, "runner-board.sqlite"), boardAttemptsEnabled: true,
      boardSessionIdentity: () => ({ birthId, incognito: false }),
    });
    try {
      const runner = new TaskRunner({
        store, runtime: fixture.service, sessionLoader: fixture.sessionStore,
        defaultMaxSteps: 3, enabled: true, runOnCreate: false,
        backoff: { initialMs: 1, maxMs: 5 },
      });
      const card = store.create({ sessionId: chat.id, origin: "cli", userMessage: "task", maxAttempts: 1 });
      const cardTools = buildBoardCardTools({ taskStore: store });
      const block = cardTools.find(tool => tool.name === "tasks.block")!;
      const boardNames = ["tasks.block", "tasks.comment", "tasks.request_review"];
      expect(cardTools.map(tool => tool.name).sort()).toEqual(boardNames);
      const baseGrammar = await buildGrammar(PLAIN_INSTRUCT_PROFILE);
      let admittedBoardNames: string[] = [];
      let turnGrammar = baseGrammar;
      fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
        admittedBoardNames = boardNames.filter(name => options.toolFilter?.(name));
        turnGrammar = resolveStepGrammar(
          options.toolFilter === undefined ? {} : { toolFilter: options.toolFilter },
          { grammar: baseGrammar, registry: {} as never },
          DEFAULT_TOOL_DESCRIPTORS,
          false,
          false,
        );
        const written = await block.run({ reason: "Pending a review" }, {
          workingDir: value.workingDir, sessionId: value.id, sessionBirthId: sessionBirthId(value),
          stepIndex: 0, signal: options.signal!,
        });
        expect(written.status).toBe("ok");
        return result(value, options);
      });
      expect((await runner.runOne(card.id))?.status).toBe("completed");
      expect(admittedBoardNames).toEqual(boardNames);
      const unavailableToScheduler = new Set([
        "ask_user", "project.backlog.add", "project.brief", "project.lesson.propose", "project.milestone", "project.plan",
      ]);
      const expectedGrammarNames = DEFAULT_TOOL_DESCRIPTORS.map(tool => tool.name)
        .filter(name => !unavailableToScheduler.has(name)).sort();
      expect(grammarToolNames(turnGrammar)).toEqual(expectedGrammarNames);
      expect(store.boardCards().find(row => row.task.id === card.id)?.lane).toBe("blocked");
      expect(store.listBoardComments(card.id, () => true)?.[0]?.text).toBe("Pending a review");
    } finally { store.close(); }
  });

  it("keeps a chat turn's grammar byte-identical while hiding the board card tools (ATO-2497)", async () => {
    const optionsFor = async (id: string, extra: Parameters<typeof fixture.service.executeTurn>[2]) => {
      await fixture.service.executeTurn(session(id), "request", extra);
      return fixture.loop.runTurn.mock.calls.at(-1)?.[1];
    };
    const grammar = "tool-name ::= old\n";
    const descriptors = ["reply", "finish", "tasks.list", "tasks.comment", "tasks.block", "tasks.request_review"]
      .map((name) => ({ name, summary: name, argsSchema: "{}" }));
    const grammarFor = (toolFilter: ((name: string) => boolean) | undefined) => resolveStepGrammar(
      toolFilter !== undefined ? { toolFilter } : {},
      { grammar, registry: {} as never },
      descriptors,
      false,
      false,
    );
    // A TUI turn had no filter: the base grammar goes out untouched.
    const tui = (await optionsFor("tui-grammar", { origin: "tui" }))?.toolFilter;
    expect(descriptors.filter(tool => tui?.(tool.name)).map(tool => tool.name)).toEqual(["reply", "finish", "tasks.list"]);
    expect(grammarFor(tui)).toBe(grammar);
    const reviewed = await optionsFor("reviewed-tui", { origin: "tui", interactive: true, userMessageOrigin: "runtime" });
    expect(reviewed).toMatchObject({ userMessageOrigin: "runtime", lspHumanInput: true });
    // A desktop turn already narrowed for ask_user still narrows.
    const desktop = (await optionsFor("desktop-grammar", { origin: "sidecar" }))?.toolFilter;
    expect(grammarFor(desktop)).not.toBe(grammar);
  });

  it("records a desktop turn as unable to ask for the length of the turn only (ATO-489)", async () => {
    const turnsWithoutQuestions = new Set<string>();
    const service = createRuntimeTurnService(fixture.config, {
      ...fixture.deps,
      sessions: { ...fixture.deps.sessions, turnsWithoutQuestions },
    });
    const seen: boolean[] = [];
    fixture.loop.runTurn.mockImplementation(async (value: SessionState, options: RunTurnOptions) => {
      seen.push(turnsWithoutQuestions.has(value.id));
      return result(value, options);
    });
    await service.executeTurn(session("desk"), "request", { origin: "sidecar" });
    await service.executeTurn(session("term"), "request", { origin: "tui" });
    expect(seen).toEqual([true, false]);
    expect(turnsWithoutQuestions.size).toBe(0);
  });

  it("marks the turn's progress at its start and checkpoints every completed step (ATO-1109)", async () => {
    const begin = vi.spyOn(fixture.sessionStore, "beginTurn");
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
      fixture.events.push("loop");
      const afterStep = { ...value, turns: [...value.turns, userTurn("task words")] };
      options.onStepCheckpoint?.(afterStep, { stepIndex: 0, stepsTaken: 1 });
      options.onStepCheckpoint?.(afterStep, { stepIndex: 1, stepsTaken: 2 });
      return result(value, options);
    });
    await fixture.service.executeTurn(session(), "[Resumed] note\n\nThe task:\ntask words", {
      maxSteps: 40, checkpoint: { taskId: "task-1", resumes: 2, request: "task words" },
    });
    const initial = begin.mock.calls[0]?.[2];
    expect(initial).toMatchObject({ stepsDone: 0, lastStepIndex: -1, request: "task words", resumes: 2, options: { taskId: "task-1", maxSteps: 40 } });
    expect(fixture.checkpoints.map((c) => [c.progress.stepsDone, c.progress.lastStepIndex])).toEqual([[1, 0], [2, 1]]);
    expect(fixture.checkpoints[1]?.progress).toMatchObject({ request: "task words", resumes: 2, options: { taskId: "task-1" } });
    expect(fixture.checkpoints[0]?.state.turns.at(-1)).toMatchObject({ kind: "user", text: "task words" });
    expect(fixture.events).toEqual(["recorder", "pin", "begin", "loop", "checkpoint:1", "checkpoint:2", "finish", "shell-turn", "clear:session", "unpin:session"]);
  });

  it("a checkpoint that cannot be written does not stop the turn", async () => {
    vi.spyOn(fixture.sessionStore, "checkpointTurn").mockImplementation(() => { throw new Error("database is locked"); });
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
      options.onStepCheckpoint?.(value, { stepIndex: 0, stepsTaken: 1 });
      return result(value, options);
    });
    const output = await fixture.service.executeTurn(session(), "request");
    expect(output.reason).toBe("reply");
  });

  it("the model router never moves a pinned turn, and an unrouted turn resets the chain head (ATO-483)", async () => {
    const setTurnPrimary = vi.spyOn(fixture.deps.inference.fallbackChain, "setTurnPrimary");
    const active = resolveLlmConfig(fixture.config).activeTextProvider;
    // The default test config has no `llm` block (the runtime synthesizes
    // one), so materialize it before turning the router on.
    fixture.config.llm = { ...resolveLlmConfig(fixture.config), router: { enabled: true, rules: [{ provider: active }] } };
    await fixture.service.executeTurn(session(), "request", { providerId: active });
    expect(setTurnPrimary).not.toHaveBeenCalled();
    // A rule naming the active provider routes nothing: the head is put
    // back, and the router never pins the turn itself.
    await fixture.service.executeTurn(session("other"), "request");
    expect(setTurnPrimary).toHaveBeenCalledWith("other", null);
    expect(fixture.loop.runTurn.mock.calls[1]?.[1]).not.toHaveProperty("providerId");
  });

  it("unknown pins reject before enqueue and before recorder/all other turn work", async () => {
    const enqueue = vi.spyOn(fixture.turnController, "enqueue");
    await expect(fixture.service.runTurn(session(), "request", { providerId: "unknown" }))
      .rejects.toThrow('cannot pin turn to llm provider "unknown": not configured');
    expect(enqueue).not.toHaveBeenCalled();
    expect(fixture.events).toEqual([]);
  });

  it("refuses a known Codex turn model before enqueue, variant construction or client work (W4.2)", async () => {
    const current = resolveLlmConfig(fixture.config);
    fixture.config.llm = { ...current, providers: [...current.providers, {
      id: "codex", kind: "subscription-cli", subscriptionCli: { cli: "codex" },
      defaultChatModel: "base", userModels: [{ id: "other", kind: "chat" }],
    }] };
    const registry = fixture.providers.providerRegistry;
    const getProvider = registry.getProvider.bind(registry);
    vi.spyOn(registry, "getProvider").mockImplementation(id => id === "codex" ? getProvider("local-llama") : getProvider(id));
    const variant = vi.spyOn(registry, "modelVariant");
    const enqueue = vi.spyOn(fixture.turnController, "enqueue");
    await expect(fixture.service.runTurn(session(), "request", { providerId: "codex", model: "other" })).rejects.toThrow(/Codex CLI/);
    expect(enqueue).not.toHaveBeenCalled();
    expect(variant).not.toHaveBeenCalled();
    expect(fixture.loop.runTurn).not.toHaveBeenCalled();
    expect(fixture.events).toEqual([]);
  });

  it("a turn on a project's own cloud model runs pinned to it and leaves the active provider and config alone (ATO-1148)", async () => {
    const local = resolveLlmConfig(fixture.config).providers[0]!;
    fixture.config.llm = {
      activeTextProvider: "local-llama",
      activeEmbeddingProvider: "local-llama-embed",
      toolTransport: "auto",
      providers: [
        local,
        { id: "cloud", kind: "openai-compatible", baseUrl: "https://api.example.invalid/v1", apiKey: "k", defaultChatModel: "default-model",
          userModels: [{ id: "project-model" }] },
      ],
    } as never;
    const registry = fixture.providers.providerRegistry;
    await registry.mergeProvidersFromConfig(fixture.config, { config: fixture.config, logger: fixture.deps.logger } as never);
    const swap = vi.spyOn(registry, "swapActive");

    const output = await fixture.service.runTurn(session(), "request", { providerId: "cloud", model: "project-model" });

    const options = fixture.loop.runTurn.mock.calls[0]?.[1];
    expect(options).toMatchObject({ providerId: "cloud", model: "project-model" });
    // Marked per-turn: resuming the session must not adopt it as the
    // global default (planModelRestore skips per-turn stamps).
    expect(output.session.metadata?.llm).toEqual({ providerId: "cloud", chatModel: "project-model", perTurn: true });
    expect(output.session.metadata?.llmRoute).toMatchObject({ main: { providerId: "cloud", model: "project-model" } });
    expect(swap).not.toHaveBeenCalled();
    expect(registry.activeTextProviderId).toBe("local-llama");
    expect(resolveLlmConfig(fixture.config).activeTextProvider).toBe("local-llama");
    expect(resolveLlmConfig(fixture.config).providers.find((p) => p.id === "cloud")?.defaultChatModel).toBe("default-model");
  });

  it("a per-turn model is refused before enqueue on a local provider or without a provider (ATO-1148)", async () => {
    const enqueue = vi.spyOn(fixture.turnController, "enqueue");
    await expect(fixture.service.runTurn(session(), "request", { providerId: "local-llama", model: "other.gguf" }))
      .rejects.toThrow(/local model, which is shared by all projects/);
    await expect(fixture.service.runTurn(session(), "request", { model: "some-model" }))
      .rejects.toThrow(/needs the provider it runs on/);
    expect(enqueue).not.toHaveBeenCalled();
    expect(fixture.loop.runTurn).not.toHaveBeenCalled();
  });

  it("a known local server model requires a worker stamp, including for subagent origin (ATO-1669)", async () => {
    const local = resolveLlmConfig(fixture.config).providers[0]!;
    fixture.config.llm = {
      activeTextProvider: "local-llama",
      activeEmbeddingProvider: "local-llama-embed",
      toolTransport: "auto",
      providers: [
        local,
        { id: "lmstudio", kind: "openai-compatible", baseUrl: "http://127.0.0.1:1234/v1", apiKey: "k", defaultChatModel: "default-model", userModels: [{ id: "role-model" }] },
      ],
    } as never;
    const registry = fixture.providers.providerRegistry;
    await registry.mergeProvidersFromConfig(fixture.config, { config: fixture.config, logger: fixture.deps.logger } as never);

    await expect(fixture.service.runTurn(session("person"), "request", { providerId: "lmstudio", model: "role-model" }))
      .rejects.toThrow(/local model, which is shared by all projects/);
    expect(fixture.loop.runTurn).not.toHaveBeenCalled();

    await expect(fixture.service.runTurn(session("spoofed-worker"), "request", { origin: "subagent", providerId: "lmstudio", model: "role-model" })).rejects.toThrow(/local model/);
    for (const origin of ["fusion", "subagent"] as const) {
      const worker = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "parent", taskId: origin } });
      await fixture.service.runTurn(worker, "request", { origin, providerId: "lmstudio", model: "role-model" });
    }
    expect(fixture.loop.runTurn).toHaveBeenCalledTimes(2);
    expect(fixture.loop.runTurn.mock.calls[1]?.[1]).toMatchObject({ providerId: "lmstudio", model: "role-model" });
  });

  it("rechecks the public session birth after queue ownership before a Discord replay", async () => {
    const gate = deferred<void>();
    const original = session("replay-fixture");
    let fresh = original;
    Object.assign(fixture.sessionStore, { loadHeadlessResume: () => fresh });
    const ahead = fixture.turnController.enqueue({ sessionId: original.id, origin: "http", run: () => gate.promise });
    const queued = fixture.service.runTurn(original, "fixture", {
      origin: "discord", admitPublicSession: state => state.birthId === original.birthId,
    });
    fresh = session(original.id);
    gate.resolve();
    await ahead;
    await expect(queued).rejects.toThrow("chat unavailable");
    expect(fixture.loop.runTurn).not.toHaveBeenCalled();
  });

  it("declines the reviewed TUI snapshot if its chat birth changed before FIFO admission", async () => {
    const gate = deferred<void>();
    const original = session("command-fixture");
    let stored = original;
    Object.assign(fixture.sessionStore, { loadHeadlessResume: () => stored });
    const ahead = fixture.turnController.enqueue({ sessionId: original.id, origin: "http", run: () => gate.promise });
    const pending = fixture.service.runTurn(original, "fixture", {
      origin: "tui", admitPublicSession: fresh => fresh.birthId === original.birthId && fresh.workingDir === original.workingDir,
    });
    stored = session(original.id);
    gate.resolve();
    await ahead;
    await expect(pending).rejects.toThrow("chat unavailable");
    expect(fixture.loop.runTurn).not.toHaveBeenCalled();
  });

  it("same-session queued callbacks load state when they acquire the lock", async () => {
    const gate = deferred<void>();
    fixture.loop.runTurn.mockImplementationOnce(async (value, options) => { await gate.promise; return result(value, options); });
    const stale = session();
    const first = fixture.service.runTurn(stale, "first", { origin: "scheduler" });
    const second = fixture.service.runTurn(stale, "second", { origin: "scheduler" });
    gate.resolve();
    await Promise.all([first, second]);
    expect(fixture.loop.runTurn.mock.calls[1]?.[0].turns).toHaveLength(2);
    expect(fixture.rows.get(stale.id)?.turns).toHaveLength(4);
  });

  it("queued cancellation never invokes the loop and different sessions remain independent", async () => {
    const gate = deferred<void>();
    fixture.loop.runTurn.mockImplementationOnce(async (value, options) => { await gate.promise; return result(value, options); });
    const first = fixture.service.runTurn(session(), "first", { origin: "scheduler" });
    await flushNaming();
    const abort = new AbortController();
    const failure = new Error("cancel queued");
    const queued = fixture.service.runTurn(session(), "queued", { origin: "scheduler", signal: abort.signal });
    abort.abort(failure);
    await expect(queued).rejects.toBe(failure);
    const independent = await fixture.service.runTurn(session("independent"), "other", { origin: "scheduler" });
    expect(independent.session.id).toBe("independent");
    gate.resolve(); await first;
    expect(fixture.loop.runTurn).toHaveBeenCalledTimes(2);
  });

  it("cancelled thrown turns restore the old error and release before cleanup", async () => {
    const old = { ...session(), lastError: "prior error" };
    fixture.rows.set(old.id, old);
    const abort = new AbortController(); abort.abort();
    const failure = new Error("transport wrapped abort");
    fixture.loop.runTurn.mockRejectedValue(failure);
    await expect(fixture.service.executeTurn(old, "request", { signal: abort.signal })).rejects.toBe(failure);
    expect(fixture.rows.get(old.id)).toMatchObject({ status: "cancelled", lastError: "prior error" });
    expect(fixture.events.slice(-4)).toEqual(["release:cancelled", "shell-turn", "clear:session", "unpin:session"]);
  });

  const cancelledLoop = () => fixture.loop.runTurn.mockImplementation(async (value: SessionState, options: RunTurnOptions) => {
    const out = result(value, options);
    return { ...out, session: { ...out.session, status: "cancelled", lastError: null }, reason: "cancelled" } as RunTurnResult;
  });

  it("W2.1 never turns an earlier human Stop into a serve quit while unwinding", async () => {
    const abort = new AbortController();
    fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
      abort.abort();
      fixture.setStopping(true);
      return { ...result(value, options), reason: "cancelled", session: { ...value, status: "cancelled", lastError: null } };
    });
    const output = await fixture.service.executeTurn(session(), "request", { signal: abort.signal });
    expect(output.session).toMatchObject({ status: "cancelled", lastError: null });
  });

  it("W2.1 keeps the thrown error instance, prototype and cause during serve quit", async () => {
    const abort = new AbortController();
    const failure = new TypeError("fixture-private-token C:\\private\\account", { cause: new RangeError("cause") });
    fixture.loop.runTurn.mockImplementationOnce(async () => {
      fixture.setStopping(true);
      abort.abort();
      throw failure;
    });
    const old = session();
    fixture.rows.set(old.id, old);
    await expect(fixture.service.executeTurn(old, "request", { signal: abort.signal })).rejects.toBe(failure);
    expect(failure).toBeInstanceOf(TypeError);
    expect(failure.cause).toBeInstanceOf(RangeError);
    expect(fixture.rows.get(old.id)).toMatchObject(INTERRUPTED_TURN_ENDING);
  });

  it("a chat turn cancelled while the host stops ends as interrupted, its transcript kept (ATO-1688)", async () => {
    cancelledLoop();
    fixture.setStopping(true);
    const output = await fixture.service.executeTurn(session(), "request");
    expect(fixture.rows.get("session")).toMatchObject({ status: INTERRUPTED_TURN_ENDING.status, lastError: INTERRUPTED_TURN_ENDING.lastError });
    expect(fixture.rows.get("session")?.turns.map((t) => t.kind)).toEqual(["user", "assistant_reply"]);
    expect(output.session.lastError).toBe(INTERRUPTED_TURN_ENDING.lastError);
  });

  it("a person's Stop keeps its own end, with the host running or only shutting down (ATO-1688)", async () => {
    cancelledLoop();
    await fixture.service.executeTurn(session("a"), "request");
    expect(fixture.rows.get("a")).toMatchObject({ status: "cancelled", lastError: null });
    fixture.setClosing(true);
    await fixture.service.executeTurn(session("b"), "request");
    expect(fixture.rows.get("b")).toMatchObject({ status: "cancelled", lastError: null });
  });

  it("a task's turn cancelled while the host stops keeps its own end: the task runner runs it again (ATO-1688)", async () => {
    cancelledLoop();
    fixture.setStopping(true);
    await fixture.service.executeTurn(session(), "request", { checkpoint: { taskId: "task-1" } });
    expect(fixture.rows.get("session")).toMatchObject({ status: "cancelled", lastError: null });
  });

  it("a thrown chat turn aborted while the host stops is released as interrupted (ATO-1688)", async () => {
    const old = { ...session(), lastError: "prior error" };
    fixture.rows.set(old.id, old);
    const abort = new AbortController(); abort.abort();
    const failure = new Error("transport wrapped abort");
    fixture.loop.runTurn.mockRejectedValue(failure);
    fixture.setStopping(true);
    await expect(fixture.service.executeTurn(old, "request", { signal: abort.signal })).rejects.toBe(failure);
    expect(fixture.rows.get(old.id)).toMatchObject(INTERRUPTED_TURN_ENDING);
  });

  it("ephemeral workers bypass persistence, trace pins and normal turn tracking", async () => {
    const worker = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "parent", taskId: "task" } });
    const begin = vi.spyOn(fixture.state.turnsInFlight, "begin");
    await fixture.service.executeTurn(worker, "brief");
    expect(fixture.loop.runTurn.mock.calls[0]?.[1]).toMatchObject({ ephemeral: true, userMessage: "brief" });
    expect(begin).not.toHaveBeenCalled();
    expect(fixture.events).toEqual(["loop", `clear:${worker.id}`, `shell-session:${worker.id}`, `slot-release:${worker.id}`]);
    expect(fixture.rows.size).toBe(0);
    expect(fixture.turnRequests.size).toBe(0);
  });

  it("releases a worker archive when its turn throws", async () => {
    const worker = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "private-parent", taskId: "task" } });
    const failure = new Error("worker failed");
    fixture.loop.runTurn.mockImplementationOnce(async () => {
      expect(privacyVaultFor(worker.id).mask("worker@example.test")).toBe("[EMAIL_1]");
      throw failure;
    });
    try {
      await expect(fixture.service.executeTurn(worker, "brief")).rejects.toBe(failure);
      expect(privacyVaultFor(worker.id).unmask("[EMAIL_1]")).toBe("[EMAIL_1]");
    } finally {
      forgetPrivacyVault(worker.id);
    }
  });

  it("a worker browses as its parent's worker and its browser tabs end with its turn, even when it throws (ATO-961)", async () => {
    const ended: string[] = [];
    const stop = onBrowserWorkerEnd(id => { ended.push(id); });
    try {
      const scopes: Array<{ scope: BrowserRunScope | undefined; endedSoFar: string[] }> = [];
      fixture.loop.runTurn.mockImplementation(async (value, options) => {
        scopes.push({ scope: currentBrowserScope(), endedSoFar: [...ended] });
        if (options.userMessage === "throws") throw new Error("worker failed");
        return result(value, options);
      });
      const watched = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "parent", taskId: "task" } });
      await runInBrowserScope({ sessionId: "parent", attended: true }, () => fixture.service.executeTurn(watched, "brief"));
      expect(scopes[0]?.scope).toEqual({ sessionId: watched.id, attended: true, workerOf: "parent" });
      // Not before the turn ran: the worker still needed its tabs then.
      expect(scopes[0]?.endedSoFar).toEqual([]);
      expect(ended).toEqual([watched.id]);

      const failing = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "parent", taskId: "task-2" } });
      await expect(fixture.service.executeTurn(failing, "throws")).rejects.toThrow("worker failed");
      expect(scopes[1]?.scope).toEqual({ sessionId: failing.id, attended: false, workerOf: "parent" });
      expect(ended).toEqual([watched.id, failing.id]);
    } finally {
      stop();
    }
  });

  it("records the reply a turn answers for the input guard, hands it to workers, and clears both (ATO-860)", async () => {
    const parent = { ...session("parent"), turns: [userTurn("Clean sales.csv"), assistantReplyTurn("Replace sales.csv?")] };
    const worker = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "parent", taskId: "task" } });
    const seen: Array<{ reply: string | undefined; request: string | undefined }> = [];
    fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
      seen.push({ reply: fixture.turnPreviousReplies.get(value.id), request: fixture.turnRequests.get(value.id) });
      await fixture.service.executeTurn(worker, "brief without a quoted request");
      return result(value, options);
    }).mockImplementationOnce(async (value, options) => {
      seen.push({ reply: fixture.turnPreviousReplies.get(value.id), request: fixture.turnRequests.get(value.id) });
      return result(value, options);
    });
    await fixture.service.executeTurn(parent, "yes");
    expect(seen[0]?.reply).toBe("Replace sales.csv?");
    // The worker reads its parent's question; its block-less brief agrees to nothing.
    expect(seen[1]?.reply).toBe("Replace sales.csv?");
    expect(seen[1]?.request?.startsWith(NO_OPERATOR_WORDS_MARKER)).toBe(true);
    expect(fixture.turnPreviousReplies.size).toBe(0);
    expect(fixture.turnRequests.size).toBe(0);
  });

  it("records a worker's whole operator request for the input guard, not its brief's clipped quote", async () => {
    const full = `${"spec ".repeat(2_000)}Read sales.csv.`;
    const brief = `TASK t1\n${ORIGINAL_REQUEST_BEGIN_MARKER}\n${full.slice(0, 6_000)}\n${ORIGINAL_REQUEST_END_MARKER}\nYour part is TASK t1.`;
    const worker = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "parent", taskId: "task", operatorRequest: full } });
    let seen: string | undefined;
    fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
      seen = fixture.turnRequests.get(value.id);
      return result(value, options);
    });
    await fixture.service.executeTurn(worker, brief);
    expect(seen).toContain("Read sales.csv.");
    expect(seen).toContain("Your part is TASK t1.");
    expect(fixture.turnRequests.size).toBe(0);
  });

  it("holds the parent's modes for workers created after a setting edit, then refreshes the next turn", async () => {
    const providerId = fixture.providers.providerRegistry.activeText.id;
    const llm = resolveLlmConfig(fixture.config);
    fixture.config.llm = { ...llm, providers: llm.providers.map(p => ({ ...p, modelMode: "cloud" as const })) };
    const started = deferred<RunTurnOptions>();
    const resume = deferred<void>();
    fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
      started.resolve(options);
      await resume.promise;
      return result(value, options);
    });
    const parent = fixture.service.executeTurn(session("parent"), "request");
    const options = await started.promise;
    expect(resolveModelMode(options.modelModePolicy!, providerId).mode).toBe("cloud");
    fixture.config.llm = { ...fixture.config.llm, providers: fixture.config.llm.providers.map(p => ({ ...p, modelMode: "local" as const })) };
    const worker = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: "parent", taskId: "task" } });
    await fixture.service.executeTurn(worker, "brief", { providerId });
    const workerOptions = fixture.loop.runTurn.mock.calls[1]![1];
    expect(workerOptions.modelModePolicy).toBe(options.modelModePolicy);
    expect(resolveModelMode(workerOptions.modelModePolicy!, providerId).mode).toBe("cloud");
    resume.resolve();
    await parent;
    await fixture.service.executeTurn(session("parent"), "next");
    expect(resolveModelMode(fixture.loop.runTurn.mock.calls[2]![1].modelModePolicy!, providerId).mode).toBe("local");
  });

  it("steering checks only the actual inbox acceptance gate", () => {
    const busy = vi.spyOn(fixture.turnController, "isBusy").mockImplementation(() => { throw new Error("must not check busy"); });
    expect(fixture.service.steer("session", "change")).toBe(false);
    fixture.steeringInbox.open("session");
    expect(fixture.service.steer("session", "change")).toBe(true);
    expect(fixture.steeringInbox.drain("session")).toEqual(["change"]);
    expect(busy).not.toHaveBeenCalled();
  });

  it("telemetry reads analytics at settlement and excludes scheduler/fusion turns", async () => {
    const getAnalytics = vi.spyOn(fixture.deps.telemetry.observability, "getAnalytics");
    const capture = vi.spyOn(analytics, "captureMessageSent");
    await fixture.service.runTurn(session(), "request", { origin: "scheduler" });
    await fixture.service.runTurn(session("fusion"), "request", { origin: "fusion" });
    expect(getAnalytics).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    await fixture.service.runTurn(session("human"), "request");
    expect(getAnalytics).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(null, fixture.deps.telemetry.analyticsStateStore, expect.objectContaining({ outcome: "reply", stepCount: 1 }));
  });

  it("telemetry excludes subagent worker turns like fusion ones (ATO-1669)", async () => {
    const getAnalytics = vi.spyOn(fixture.deps.telemetry.observability, "getAnalytics");
    const capture = vi.spyOn(analytics, "captureMessageSent");
    const begin = vi.spyOn(fixture.deps.telemetry.turnUsageMeter, "begin");
    await fixture.service.runTurn(session("subagent"), "request", { origin: "subagent" });
    expect(fixture.loop.runTurn).toHaveBeenCalledTimes(1);
    expect(getAnalytics).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    expect(begin).not.toHaveBeenCalled();
    await fixture.service.runTurn(session("human"), "request");
    expect(begin).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("hands a person's turn its metered token totals, and leaves them off when nothing was reported (ATO-276)", async () => {
    const meter = fixture.deps.telemetry.turnUsageMeter;
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
      meter.record({ sessionId: value.id, usage: { promptTokens: 120, completionTokens: 8, totalTokens: 128 } });
      meter.record({ sessionId: value.id, usage: { promptTokens: 30, completionTokens: 2, totalTokens: 32 } });
      return result(value, options);
    });
    const metered = await fixture.service.runTurn(session("metered"), "request");
    expect(metered.usage).toEqual({ promptTokens: 150, completionTokens: 10 });
    const silent = await fixture.service.runTurn(session("silent"), "request");
    expect(silent.usage).toBeUndefined();
  });

  it("reports the project before and after a saved turn (issue #39)", async () => {
    const seen: Array<[string, unknown, unknown]> = [];
    const project = { milestones: [], gate: { kind: "brief" as const } };
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) =>
      result({ ...value, project } as SessionState, options));
    const service = createRuntimeTurnService(fixture.config, {
      ...fixture.deps,
      onProjectTurnEnd: (sessionId, before, after) => { seen.push([sessionId, before, after]); },
    });
    await service.runTurn(session("projected"), "request");
    expect(seen).toEqual([["projected", undefined, project]]);
  });

  it("a plan still held for the plan reviewer when the turn ends reaches the person (issue #118)", async () => {
    const seen: unknown[] = [];
    const rows = [{ taskId: "t1", title: "Build", milestoneId: "m1", worker: "local:a", reviewer: null, reason: "", basis: "preset" as const, samples: 0, estCostUsd: 0, estMs: null }];
    const project = {
      brief: { version: 1, what: "x", users: "y", how: "z", successCriteria: [{ id: "c1", text: "c" }], status: "approved" as const, draftedAfterUntrusted: false },
      plan: { rows, totals: { costUsd: 0, ms: null, unknownCostRows: 0 }, detail: "compact" as const, status: "draft" as const, version: 1, draftedAfterUntrusted: false,
        review: { outcome: "reviewed" as const, reviewer: "c:r", results: [], round: 1, sentBack: true, basis: "0123456789abcdef", costUsd: null } },
      milestones: [{ id: "m1", title: "Build", kind: "base" as const, state: "planned" as const, runIds: [], updatedAt: 1 }],
      gate: { kind: "none" as const },
    };
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) =>
      result({ ...value, project } as SessionState, options));
    const service = createRuntimeTurnService(fixture.config, {
      ...fixture.deps,
      onProjectTurnEnd: (_id, _before, after) => { seen.push(after); },
    });
    await service.runTurn(session("held"), "request");
    expect(seen[0]).toMatchObject({ gate: { kind: "plan" }, plan: { review: { sentBack: false, heldAtTurnEnd: true } } });
  });

  it("a turn queued behind a running one does not reset the running turn's usage", async () => {
    const meter = fixture.deps.telemetry.turnUsageMeter;
    const gate = deferred<void>();
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
      meter.record({ sessionId: value.id, usage: { promptTokens: 100, completionTokens: 10, totalTokens: 110 } });
      await gate.promise;
      meter.record({ sessionId: value.id, usage: { promptTokens: 20, completionTokens: 2, totalTokens: 22 } });
      return result(value, options);
    }).mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
      meter.record({ sessionId: value.id, usage: { promptTokens: 7, completionTokens: 1, totalTokens: 8 } });
      return result(value, options);
    });
    const first = fixture.service.runTurn(session("busy"), "first");
    await flushNaming();
    const second = fixture.service.runTurn(session("busy"), "second");
    await flushNaming();
    gate.resolve();
    expect((await first).usage).toEqual({ promptTokens: 120, completionTokens: 12 });
    expect((await second).usage).toEqual({ promptTokens: 7, completionTokens: 1 });
  });

  // ATO-277: after a fallover, message_sent names the provider and model
  // that answered, not the configured active ones.
  it("telemetry reports the provider that served the turn and its fallbacks", async () => {
    const registry = fixture.providers.providerRegistry;
    const active = registry.activeText;
    const backup = { ...active, id: "backup", name: "backup-service" } as typeof active;
    const getProvider = registry.getProvider.bind(registry);
    vi.spyOn(registry, "getProvider").mockImplementation((id) => (id === "backup" ? backup : getProvider(id)));
    const meter = fixture.deps.telemetry.turnUsageMeter;
    fixture.loop.runTurn.mockImplementationOnce(async (value, options) => {
      meter.recordServed(value.id, "backup");
      meter.record({ sessionId: value.id, usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, cachedTokens: 4 } });
      return result(value, options);
    });
    const service = createRuntimeTurnService(fixture.config, {
      ...fixture.deps,
      inference: {
        ...fixture.deps.inference,
        resolveActiveModelName: (providerId?: string) => (providerId === "backup" ? "backup-model" : "active-model"),
      },
    });
    const capture = vi.spyOn(analytics, "captureMessageSent");
    await service.runTurn(session("served"), "request");
    expect(capture).toHaveBeenCalledWith(null, fixture.deps.telemetry.analyticsStateStore, expect.objectContaining({
      provider: "backup-service",
      model: "backup-model",
      fallbackCalls: 1,
      cachedTokens: 4,
    }));
    const context = capture.mock.calls[0]![2];
    expect(context).not.toHaveProperty("servedProviderId");
  });

  it("telemetry falls back to the intended provider when nothing was served", async () => {
    const capture = vi.spyOn(analytics, "captureMessageSent");
    await fixture.service.runTurn(session("quiet"), "request");
    expect(capture).toHaveBeenCalledWith(null, fixture.deps.telemetry.analyticsStateStore, expect.objectContaining({
      provider: fixture.providers.providerRegistry.activeText.name,
    }));
    expect(capture.mock.calls[0]![2]).not.toHaveProperty("fallbackCalls");
  });

  it("late naming rereads stored state and respects an operator's first title", async () => {
    vi.useFakeTimers(); fixture.config.agent.nameSessions = true;
    const gate = deferred<CompletionResult>();
    fixture.deps.execution.llmComplete = async () => gate.promise;
    // Reconstruct the recipe with the same borrowed handles and the changed completion dependency.
    const service = createRuntimeTurnService(fixture.config, fixture.deps);
    const output = await service.executeTurn(session(), "request");
    expect(fixture.state.pendingSessionNamings.size).toBe(1);
    fixture.rows.set(output.session.id, { ...output.session, metadata: { ...output.session.metadata, title: "Operator title", custom: 7 } });
    gate.resolve(completion("Generated title")); await flushNaming();
    expect(fixture.rows.get(output.session.id)?.metadata).toMatchObject({ title: "Operator title", custom: 7 });
    expect(fixture.state.pendingSessionNamings.size).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("retains the parent archive until the learned review settles", async () => {
    const id = "completed-learn-review";
    const archive = privacyVaultFor(id);
    const gate = deferred<void>();
    const withTurn = vi.fn(<T>(_state: SessionState, run: () => Promise<T>) => run());
    Object.assign(fixture.deps, { experienceReview: { withTurn, maybeReview: () => true, whenIdle: () => gate.promise } });
    fixture.loop.runTurn.mockImplementationOnce(async (state, options) => {
      const turn = result(state, options);
      return { ...turn, session: { ...turn.session, status: "completed" } };
    });
    try {
      await createRuntimeTurnService(fixture.config, fixture.deps).executeTurn(session(id), "request");
      expect(withTurn).toHaveBeenCalledOnce();
      expect(privacyVaultFor(id)).toBe(archive);
      gate.resolve();
      await flushNaming();
      expect(privacyVaultFor(id)).not.toBe(archive);
    } finally {
      gate.resolve();
      forgetPrivacyVault(id);
    }
  });

  it("reopens a completed chat archive and shares it with a worker", async () => {
    const id = "continued-privacy-chat";
    const worker = createFusionWorkerSession({ workingDir: dir, meta: { parentSessionId: id, taskId: "task" } });
    fixture.loop.runTurn.mockImplementationOnce(async (state, options) => ({
      ...result(state, options), session: { ...state, status: "completed" },
    }));
    try {
      const service = fixture.service;
      const first = await service.executeTurn(session(id), "finish");
      fixture.loop.runTurn.mockImplementationOnce(async (state, options) => {
        privacyVaultFor(id).mask("continued@example.test");
        return result({ ...state, status: "pending" }, options);
      });
      await service.executeTurn(first.session, "continue");
      expect(privacyShieldSessionStats(id).masked).toBe(1);
      fixture.loop.runTurn.mockImplementationOnce(async (state, options) => {
        expect(privacyVaultFor(worker.id)).toBe(privacyVaultFor(id));
        return result(state, options);
      });
      await service.executeTurn(worker, "brief");
    } finally {
      forgetPrivacyVault(id);
      forgetPrivacyVault(worker.id);
    }
  });

  it("keeps a completed session archive until late side calls settle", async () => {
    vi.useFakeTimers();
    fixture.config.agent.nameSessions = true;
    const id = "completed-private";
    const archive = privacyVaultFor(id);
    archive.mask("initial@example.test");
    const gate = deferred<void>();
    fixture.deps.execution.llmComplete = async () => {
      await gate.promise;
      expect(privacyVaultFor(id)).toBe(archive);
      return completion("Generated title");
    };
    fixture.loop.runTurn.mockImplementationOnce(async (state, options) => {
      const turn = result(state, options);
      return { ...turn, session: { ...turn.session, status: "completed" } };
    });
    try {
      const service = createRuntimeTurnService(fixture.config, fixture.deps);
      expect((await service.executeTurn(session(id), "request")).session.status).toBe("completed");
      expect(fixture.state.pendingSessionNamings.size).toBe(1);
      expect(privacyVaultFor(id)).toBe(archive);
      gate.resolve();
      await flushNaming();
      await flushNaming();
      expect(privacyVaultFor(id)).not.toBe(archive);
    } finally {
      gate.resolve();
      await flushNaming();
      forgetPrivacyVault(id);
    }
  });

  it("shutdown forbids late naming saves and new naming controllers", async () => {
    vi.useFakeTimers(); fixture.config.agent.nameSessions = true;
    const gate = deferred<CompletionResult>();
    fixture.deps.execution.llmComplete = async () => gate.promise;
    const service = createRuntimeTurnService(fixture.config, fixture.deps);
    const output = await service.executeTurn(session(), "request");
    fixture.setClosing(true);
    gate.resolve(completion()); await flushNaming();
    expect(fixture.rows.get(output.session.id)?.metadata?.title).toBeUndefined();
    expect(fixture.state.pendingSessionNamings.size).toBe(0);
    await service.executeTurn(session("after-close"), "request");
    expect(fixture.state.pendingSessionNamings.size).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("naming's original deadline aborts its forwarded signal and releases its pending handle", async () => {
    vi.useFakeTimers(); fixture.config.agent.nameSessions = true;
    let signal: AbortSignal | undefined;
    fixture.deps.execution.llmComplete = params => new Promise((resolve, reject) => {
      void resolve; signal = params.signal;
      if (!signal) throw new Error("naming signal missing");
      signal.addEventListener("abort", () => reject(signal?.reason), { once: true });
    });
    const service = createRuntimeTurnService(fixture.config, fixture.deps);
    await service.executeTurn(session(), "request");
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(SESSION_TITLE_TIMEOUT_MS);
    expect(signal?.aborted).toBe(true);
    expect(fixture.state.pendingSessionNamings.size).toBe(0);
  });

  it("suggests a next step after an answered turn only when the setting is on (ATO-1093)", async () => {
    const calls = vi.fn(async () => completion("Add tests for the parser"));
    fixture.deps.execution.llmComplete = calls;
    const emitted: Array<[string, unknown]> = [];
    fixture.deps.emitEvent = (id, event) => { emitted.push([id, event]); };
    let service = createRuntimeTurnService(fixture.config, fixture.deps);
    await service.executeTurn(session("off"), "request");
    await flushNaming();
    expect(calls).not.toHaveBeenCalled();

    (fixture.config.tui as unknown as { nextStepSuggestions: boolean }).nextStepSuggestions = true;
    service = createRuntimeTurnService(fixture.config, fixture.deps);
    const output = await service.executeTurn(session("on"), "request");
    await flushNaming(); await flushNaming();
    expect(calls).toHaveBeenCalledTimes(1);
    expect(fixture.rows.get(output.session.id)?.metadata?.nextStep).toMatchObject({ text: "Add tests for the parser" });
    expect(emitted).toEqual([["on", { type: "next_step_suggestion", text: "Add tests for the parser" }]]);
    expect(fixture.state.pendingSessionNamings.size).toBe(0);
  });

  it("makes no naming call after a turn that stopped for money (ATO-1350)", async () => {
    vi.useFakeTimers(); fixture.config.agent.nameSessions = true;
    const naming = vi.fn(async () => completion("Generated title"));
    fixture.deps.execution.llmComplete = naming;
    const service = createRuntimeTurnService(fixture.config, fixture.deps);
    for (const stopCause of ["cost_ceiling", "credit_exhausted"] as const) {
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) =>
        ({ ...result(value, options), stopCause }));
      const output = await service.executeTurn(session(`broke-${stopCause}`), "request");
      await flushNaming();
      expect(fixture.state.pendingSessionNamings.size).toBe(0);
      expect(fixture.rows.get(output.session.id)?.metadata?.title).toBeUndefined();
    }
    expect(naming).not.toHaveBeenCalled();
    // The same first turn stopped by time still gets its title call.
    fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) =>
      ({ ...result(value, options), stopCause: "time_ceiling" }));
    await service.executeTurn(session("timed-out"), "request");
    await flushNaming();
    expect(naming).toHaveBeenCalledTimes(1);
  });

  describe("per-folder provider policy (issue #33)", () => {
    const fusionMode = (orchestrator: string, worker: string) => () => ({
      ...fixture.providers.resolveCurrentRunMode(),
      effective: "fusion" as const, stored: "fusion" as const,
      orchestratorProviderId: orchestrator, workerProviderId: worker, primaryProviderId: orchestrator,
    });
    function serviceWith(allowed: string[] | null, runMode?: ReturnType<typeof fusionMode>, allowedEgress?: string[]) {
      const sessionProviderPolicy = createSessionProviderPolicy({
        readConfig: () => ({ projects: { roots: [], constraints: allowed === null ? {} : { [dir]: { allowedProviders: allowed, ...(allowedEgress ? { allowedEgress } : {}) } } } }),
        loadSession: () => null,
      });
      return createRuntimeTurnService(fixture.config, {
        ...fixture.deps,
        inference: { ...fixture.deps.inference, sessionProviderPolicy, ...(runMode ? { resolveCurrentRunMode: runMode } : {}) },
      });
    }

    it("runs the turn inside the session folder's provider frame", async () => {
      let seen: unknown = "unset";
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
        seen = currentProviderPolicyFrame();
        return result(value, options);
      });
      await serviceWith(["local-llama"]).executeTurn(session(), "request");
      expect(seen).toMatchObject({ policy: { key: dir, allowedProviders: ["local-llama"] }, role: "the main model" });
    });

    it("an unconstrained folder still runs inside a frame (with no policy)", async () => {
      let seen: unknown = "unset";
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
        seen = currentProviderPolicyFrame();
        return result(value, options);
      });
      await serviceWith(null).executeTurn(session(), "request");
      expect(seen).toMatchObject({ policy: undefined, role: "the main model" });
    });

    it.each(["telegram", "discord", "slack", "signal", "imessage", "matrix", "googlechat", "msteams"] as const)("refuses a %s turn in a constrained folder before the model runs, with a fixed notice", async (origin) => {
      const before = fixture.loop.runTurn.mock.calls.length;
      const turn = serviceWith(["local-llama"]).runTurn(session(), "confidential question", { origin });
      await expect(turn).rejects.toBeInstanceOf(ChannelRestrictedError);
      await expect(turn).rejects.toMatchObject({ code: CHANNEL_RESTRICTED_CODE, message: CHANNEL_RESTRICTED_NOTICE });
      expect(fixture.loop.runTurn.mock.calls.length).toBe(before);
    });

    it("lets a chat turn run when the folder allows \"channels\", and leaves other origins and unconstrained folders alone", async () => {
      const before = fixture.loop.runTurn.mock.calls.length;
      await serviceWith(["local-llama"], undefined, ["channels"]).runTurn(session(), "q", { origin: "telegram" });
      await serviceWith(null).runTurn(session(), "q", { origin: "discord" });
      await serviceWith(["local-llama"]).runTurn(session(), "q", { origin: "tui" });
      expect(fixture.loop.runTurn.mock.calls.length).toBe(before + 3);
    });

    it("a fusion worker runs under its parent's stamped policy, not its own folder", async () => {
      let seen: unknown;
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
        seen = currentProviderPolicy()?.key;
        return result(value, options);
      });
      const worker = createFusionWorkerSession({
        workingDir: tmpdir(),
        meta: { parentSessionId: "parent", taskId: "t", providerPolicy: { key: "/parent/folder", allowedProviders: ["local-llama"], matchedDir: "/parent/folder" } },
      });
      await serviceWith(["local-llama"]).executeTurn(worker, "brief", { providerId: "local-llama" });
      expect(seen).toBe("/parent/folder");
    });

    it("degrades fusion to the allowed worker leg, alone and without fusion.delegate, when the orchestrator is not allowed", async () => {
      let options: RunTurnOptions | undefined;
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, o: RunTurnOptions) => {
        options = o;
        return result(value, o);
      });
      await serviceWith(["local-llama"], fusionMode("cloudy", "local-llama")).executeTurn(session(), "request");
      expect(options?.providerId).toBe("local-llama");
      expect(options?.toolFilter?.("fusion.delegate")).toBe(false);
      expect(options?.toolFilter?.("os.fs.read")).toBe(true);
    });

    it("keeps the orchestrator but hides fusion.delegate when only the worker leg is not allowed", async () => {
      let options: RunTurnOptions | undefined;
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, o: RunTurnOptions) => {
        options = o;
        return result(value, o);
      });
      await serviceWith(["local-llama"], fusionMode("local-llama", "cloudy")).executeTurn(session(), "request");
      expect(options?.providerId).toBeUndefined();
      expect(options?.toolFilter?.("fusion.delegate")).toBe(false);
    });

    it("leaves fusion alone when both legs are allowed", async () => {
      let options: RunTurnOptions | undefined;
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, o: RunTurnOptions) => {
        options = o;
        return result(value, o);
      });
      await serviceWith(["local-llama", "cloudy"], fusionMode("cloudy", "local-llama")).executeTurn(session(), "request");
      expect(options?.providerId).toBeUndefined();
      expect(options?.toolFilter?.("fusion.delegate")).toBe(true);
      expect(options?.toolFilter?.("tasks.block")).toBe(false);
    });

    it("saves the read taint a fusion worker handed to the orchestrator, at the checkpoint and at the end (issue #74)", async () => {
      const secret = join(dir, "secret");
      const config = { projects: { roots: [], constraints: { [secret]: { allowedProviders: ["local-llama"] } } } };
      const sessionProviderPolicy = createSessionProviderPolicy({ readConfig: () => config, loadSession: () => null });
      const sessionReadTaint = createSessionReadTaint({ readConfig: () => config });
      const service = createRuntimeTurnService(fixture.config, {
        ...fixture.deps,
        inference: { ...fixture.deps.inference, sessionProviderPolicy, sessionReadTaint },
      });
      const orchestrator = createEmptySessionState({ id: "orchestrator", workingDir: dir });
      fixture.loop.runTurn.mockImplementationOnce(async (value: SessionState, options: RunTurnOptions) => {
        // The loop works on its own copy; the worker taints the registered object.
        const copy = { ...value, metadata: { ...value.metadata } };
        const worker = createFusionWorkerSession({
          workingDir: dir,
          meta: { parentSessionId: "orchestrator", taskId: "t", providerPolicy: null },
        });
        await sessionReadTaint.inTurn(worker, async () => {
          sessionReadTaint.noteContent(worker.id, makeProviderPolicy({ key: secret, allowedProviders: ["local-llama"], matchedDir: secret }));
        });
        options.onStepCheckpoint?.(copy, { stepIndex: 0, stepsTaken: 1 });
        return result(copy, options);
      });
      await service.executeTurn(orchestrator, "request");
      expect(fixture.checkpoints.at(-1)?.state.metadata[READ_TAINT_METADATA_KEY]).toMatchObject({ key: secret, readFrom: [secret] });
      expect(fixture.rows.get("orchestrator")?.metadata[READ_TAINT_METADATA_KEY]).toMatchObject({ key: secret, readFrom: [secret] });
    });
  });
});

describe("stoppedForMoney (ATO-1350)", () => {
  it("is true only when the budget or the provider credit ended the turn", () => {
    expect(stoppedForMoney("cost_ceiling")).toBe(true);
    expect(stoppedForMoney("credit_exhausted")).toBe(true);
    expect(stoppedForMoney("turn_budget")).toBe(true);
    expect(stoppedForMoney("time_ceiling")).toBe(false);
    expect(stoppedForMoney("step_ceiling")).toBe(false);
    expect(stoppedForMoney("no_progress")).toBe(false);
    expect(stoppedForMoney(undefined)).toBe(false);
  });
});
