import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDotenvFromStateDir } from "../../config/load-dotenv.js";
import { clearProcessSecretsForTests } from "../../error-reporting/process-secrets.js";
import { SessionStore } from "../../session/session-store.js";
import { describe, expect, it, vi } from "vitest";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../llm/model-profile.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { getConfig } from "../../config/index.js";
import type { CompletionResult } from "../../llm/provider/completion-types.js";
import type { ToolCallBatch, ToolCallPayload } from "../../llm/grammar/tool-call-grammar.js";
import type { StepContext, StepDependencies } from "./step-contract.js";
import type { StepEvent } from "../step-events.js";
import { BatchValidationError } from "./step-errors.js";
import { createStepBatchPolicy, validateBatch } from "./step-batch-policy.js";
import { prepareStepInference } from "./step-inference.js";
import { prepareStepRepair, finishStepRepair, parseDepsFor, logTextPreview } from "./step-parsing.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import { rewriteContinuedReply } from "./answer-continuation.js";
import { parseStepBatch, finishStepBatchRepair } from "./step-batch-parsing.js";
import { prepareStepDispatch } from "./step-evidence.js";
import { commitStepBatch } from "./step-commit.js";
import { executeBatch, toBatchInputs } from "../dispatch/batch-scheduler.js";
import { CancelledError } from "../../llm/index.js";
import { executeStep } from "../step-executor.js";

function result(calls: ToolCallPayload[]): CompletionResult {
  return {
    content: JSON.stringify(calls), reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 1, predictedTokens: 1 },
    cacheHitTokens: 0, slotId: -1, modelId: "fixture",
  };
}

function fixture(): { ctx: StepContext; deps: StepDependencies; events: StepEvent[] } {
  const events: StepEvent[] = [];
  return {
    events,
    ctx: {
      session: createEmptySessionState({ id: "batch-owner-fixture", workingDir: "/fixture" }),
      toolDescriptors: [], skillCatalog: [],
      capabilities: {
        platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture",
        hasClipboard: false, hasWmctrl: false, hasNotifications: false,
      },
      stepIndex: 1, signal: new AbortController().signal, maxTokens: 2048,
    },
    deps: {
      registry: new ToolRegistry(), slotManager: new SlotManager(1),
      profile: PLAIN_INSTRUCT_PROFILE, grammar: 'root ::= "fixture"',
      toolTransport: "grammar", toolCallAdapter: null, supportsSlotAffinity: false,
      llmComplete: async () => result([{ tool: "reply", args: { text: "ok" } }]),
      onEvent: (event) => events.push(event),
    },
  };
}

function register(deps: StepDependencies, name: string): void {
  deps.registry.register({
    name, description: "fixture", readonly: name !== "os.fs.write",
    run: async () => compressToolResult({ tool: name, status: "ok", output: name }),
  });
}

describe("step batch lifecycle owner seams", () => {
  it("bounds the emitted tool name in the admission-backstop debug record", () => {
    const { ctx, deps } = fixture();
    register(deps, "os.fs.read");
    deps.logger = new StructuredLogger({ level: "debug", sinks: [] });
    const debug = vi.spyOn(deps.logger, "debug");
    const emitted = "os.fs.read" + ".".repeat(500);
    const calls = [{ tool: emitted, args: { path: "/fixture/file" } }];
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const admitted = prepareStepDispatch(ctx, deps, { kind: "batch", calls }, result(calls), policy);
    expect(admitted.calls[0]?.tool).toBe("os.fs.read");
    expect(debug).toHaveBeenCalledWith("tool name resolved to its registered form", {
      emitted: logTextPreview(emitted, 80), resolved: "os.fs.read",
    });
  });
  it.each(["initial", "repaired"].flatMap(path => ["functions.reply", "Reply"].map(emitted => ({ path, emitted }))))("joins $emitted continuation text before progress extraction on the $path path", ({ path, emitted }) => {
    const { ctx, deps } = fixture();
    register(deps, "reply");
    register(deps, "os.fs.read");
    const calls = [{ tool: emitted, args: { text: "rest" } }, { tool: "os.fs.read", args: { path: "/fixture/file" } }];
    const completion = result(calls);
    const prepared = prepareStepInference(ctx, deps);
    const originalPrompt = prepared.prompt.text;
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const args = { ctx, deps, prepared, completion, policy, assumesOpenReasoning: () => false,
      rewrite: (batch: ToolCallBatch) => rewriteContinuedReply(batch, "first part ") };
    const parsed = path === "initial" ? parseStepBatch(args) : finishStepBatchRepair(args, completion, parseDepsFor(completion, deps));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw parsed.error;
    expect(parsed.batch.calls.map(call => call.tool)).toEqual(["os.fs.read"]);
    expect(policy.progressNote?.args.text).toBe("first part rest");
    expect(calls[0]!.tool).toBe(emitted);
    expect(calls[0]!.args.text).toBe("rest");
    expect(prepared.prompt.text).toBe(originalPrompt);
  });
  it.each(["valid", "repair"])("does not yield between %s reasoning and parsed-tool admission", async (path) => {
    const { ctx, deps } = fixture();
    register(deps, "reply");
    const order: string[] = [];
    let attempt = 0;
    deps.llmComplete = async () => {
      attempt += 1;
      const value = result([{ tool: "reply", args: { text: "answer" } }]);
      if (path === "repair" && attempt === 1) value.content = "malformed output";
      else value.reasoningContent = "reasoning";
      return value;
    };
    deps.onEvent = (event) => {
      if (event.type === "reasoning") {
        order.push("reasoning");
        queueMicrotask(() => order.push("queued"));
      } else if (event.type === "tool_call_parsed") order.push("parsed");
    };
    await executeStep(ctx, deps);
    expect(order).toEqual(["reasoning", "parsed", "queued"]);
    expect(attempt).toBe(path === "repair" ? 2 : 1);
  });

  it.each(["unary", "stream"].flatMap((transport) =>
    [false, true].map((needsRepair) => ({ transport, needsRepair })),
  ))("counts provider calls per step ($transport, repair=$needsRepair)", async ({ transport, needsRepair }) => {
    const { ctx, deps, events } = fixture();
    register(deps, "reply");
    const initial = result([{ tool: "reply", args: { text: "answer" } }]);
    if (needsRepair) initial.content = "malformed output";
    const provider = vi.fn(async () => result([{ tool: "reply", args: { text: "answer" } }]));
    deps.llmComplete = transport === "unary"
      ? provider.mockResolvedValueOnce(initial)
      : provider;
    const stream = vi.fn(async function* () {
      yield { delta: initial.content, reasoningDelta: "", done: true };
      return initial;
    });
    if (transport === "stream") deps.llmCompleteStream = stream;
    await executeStep(ctx, deps);
    expect(provider.mock.calls.length + stream.mock.calls.length).toBe(needsRepair ? 2 : 1);
    expect(stream).toHaveBeenCalledTimes(transport === "stream" ? 1 : 0);
    expect(events.filter((event) => event.type === "parse_retry")).toHaveLength(needsRepair ? 1 : 0);
  });

  it("reads live grants before the level and runs an unattended mutation batch in emitted order", () => {
    const { ctx, deps } = fixture();
    register(deps, "os.fs.write");
    const reads: string[] = [];
    let level: 1 | 5 = 1;
    deps.approvalPosture = {
      sessionGrants: (id) => { reads.push(`grants:${id}`); return { categories: [] }; },
      getLevel: () => { reads.push(`level:${level}`); return level; },
    };
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const batch: ToolCallBatch = {
      kind: "batch", calls: [
        { tool: "os.fs.write", args: { path: "first", content: "a" } },
        { tool: "os.fs.write", args: { path: "second", content: "b" } },
      ],
    };
    const validation = validateBatch(batch, deps.registry);
    expect(validation.ok).toBe(false);
    if (validation.ok) throw new Error("expected approval-gated validation");
    expect(validation.error).toBeInstanceOf(BatchValidationError);
    level = 5;
    expect(policy.tryTrimApprovalGated(batch, validation.error)?.batch).toBe(batch);
    expect(policy.runInOrder).toBe(true);
    expect(reads).toEqual(["grants:batch-owner-fixture", "level:5"]);
    expect(policy.trimmedBatchNotice).toBeUndefined();
  });

  it("replaces an initial progress note with the note from the repaired batch", async () => {
    const { ctx, deps } = fixture();
    register(deps, "os.fs.read");
    // Registered but with no resource class: the batch shape is what
    // fails. An unregistered name would no longer force a repair — it
    // is answered with an error result at dispatch instead.
    register(deps, "unclassified.fixture");
    const initial = result([
      { tool: "unclassified.fixture", args: {} },
      { tool: "os.fs.read", args: { path: "/fixture/initial" } },
      { tool: "reply", args: { text: "old note" } },
    ]);
    deps.llmComplete = async () => result([
      { tool: "os.fs.read", args: { path: "/fixture/a" } },
      { tool: "reply", args: { text: "new note" } },
    ]);
    const prepared = prepareStepInference(ctx, deps);
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const parsingArgs = { ctx, deps, prepared, completion: initial, assumesOpenReasoning: () => false, policy };
    const first = parseStepBatch(parsingArgs);
    if (first.ok) throw new Error("fixture must require repair");
    const repairArgs = { ctx, deps, ...prepared, parsed: first, assumesOpenReasoning: () => false, onRetryReasoning: () => {} };
    const repair = prepareStepRepair(repairArgs);
    const completion = await deps.llmComplete(repair.buildRequest());
    const retryParseDeps = finishStepRepair(repairArgs, repair, completion);
    const parsed = finishStepBatchRepair(parsingArgs, completion, retryParseDeps);
    expect(parsed.batch.calls.map((call) => call.tool)).toEqual(["os.fs.read"]);
    expect(policy.progressNote?.args.text).toBe("new note");
  });

  // ATO-1365: the repair parse decodes wire names against the list the
  // request was BUILT from (`stepDescriptors`), not the full catalog.
  it("parses the repaired native batch against the descriptors the request was built from", () => {
    const { ctx, deps } = fixture();
    deps.toolTransport = "native_tools";
    register(deps, "mcp.srv.foo__bar");
    register(deps, "mcp.srv.foo.bar");
    const tool = (name: string) => ({ name, tier: "frequent" as const, summary: name, argsSchema: "" });
    // Offered on the wire: both tools, so the underscored one went out
    // as `mcp__srv__foo__bar_2`. The full catalog alone has no collision.
    const prepared = {
      stepDescriptors: [tool("mcp.srv.foo__bar"), tool("mcp.srv.foo.bar")],
      stepToolDescriptors: [tool("mcp.srv.foo__bar")],
      thinkingOff: false,
    } as unknown as ReturnType<typeof prepareStepInference>;
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const completion: CompletionResult = {
      ...result([]), content: "",
      toolCalls: [{ id: "c1", type: "function", function: { name: "mcp__srv__foo__bar_2", arguments: "{}" } }],
    };
    const parsingArgs = { ctx, deps, prepared, completion, assumesOpenReasoning: () => false, policy };
    const parsed = finishStepBatchRepair(parsingArgs, completion, { toolTransport: "native_tools", toolCallAdapter: null });
    expect(parsed.batch.calls.map((call) => call.tool)).toEqual(["mcp.srv.foo__bar"]);
  });

  it("holds an unsupported check claim once, preserves the refused call and merges the next-step notice", () => {
    const { ctx, deps, events } = fixture();
    register(deps, "reply");
    let noticed = false;
    deps.claimEvidence = { noticed: () => noticed, markNoticed: () => { noticed = true; } };
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    policy.appendTrimNotice("existing notice");
    const call = { tool: "reply", args: { text: "Tests pass." } };
    const batch: ToolCallBatch = { kind: "single", calls: [call] };
    const admitted = prepareStepDispatch(ctx, deps, batch, result(batch.calls), policy);
    expect(noticed).toBe(true);
    expect(admitted.calls).toEqual([]);
    expect(admitted.suppressed?.call).toBe(call);
    expect(admitted.suppressed?.result.details?.notDelivered).toBe(true);
    expect(policy.trimmedBatchNotice?.startsWith("existing notice\n\n")).toBe(true);
    expect(events).toContainEqual({ type: "tool_call_parsed", call, batchIndex: 0, batchSize: 1 });
    const second = prepareStepDispatch(ctx, deps, batch, result(batch.calls), policy);
    expect(second.suppressed).toBeNull();
    expect(second.calls[0]).toBe(call);
  });

  // ATO-1674: a name is resolved to its registered form before any check
  // reads it. `functions.reply` used to reach the claim hold as a tool
  // that is not `reply`, so an unverified claim went out unheld.
  it("holds an unverified claim in a reply written as `functions.reply`", () => {
    const { ctx, deps } = fixture();
    register(deps, "reply");
    let noticed = false;
    deps.claimEvidence = { noticed: () => noticed, markNoticed: () => { noticed = true; } };
    const prepared = prepareStepInference(ctx, deps);
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const completion = result([{ tool: "functions.reply", args: { text: "Tests pass." } }]);
    const parsed = parseStepBatch({ ctx, deps, prepared, completion, assumesOpenReasoning: () => false, policy });
    if (!parsed.ok) throw new Error("fixture must parse");
    expect(parsed.batch.calls.map((call) => call.tool)).toEqual(["reply"]);
    const admitted = prepareStepDispatch(ctx, deps, parsed.batch, completion, policy);
    expect(noticed).toBe(true);
    expect(admitted.calls).toEqual([]);
    expect(admitted.suppressed?.call.tool).toBe("reply");
    expect(admitted.suppressed?.result.details?.notDelivered).toBe(true);
  });

  it("trims a batch whose approval-gated call is spelled another way, as for its registered name", () => {
    const { ctx, deps, events } = fixture();
    register(deps, "os.fs.write");
    register(deps, "os.fs.read");
    const prepared = prepareStepInference(ctx, deps);
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const completion = result([
      { tool: "functions.os.fs.write", args: { path: "a", content: "a" } },
      { tool: "os.fs.read", args: { path: "b" } },
    ]);
    const parsed = parseStepBatch({ ctx, deps, prepared, completion, assumesOpenReasoning: () => false, policy });
    // Not a parse failure sent to repair: the normal trim to the gated call.
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.batch.calls.map((call) => call.tool)).toEqual(["os.fs.write"]);
    expect(policy.trimmedBatchNotice).toBeDefined();
    expect(events).toContainEqual(expect.objectContaining({
      type: "batch_trimmed", kept: "os.fs.write", reason: "approval-gated-batched",
    }));
  });

  it("commits results in model order after the second tool finishes first", async () => {
    const { ctx, deps } = fixture();
    let finishFirst = () => {};
    const firstGate = new Promise<void>((resolve) => { finishFirst = resolve; });
    const settled: string[] = [];
    deps.registry.register({
      name: "os.fs.read", description: "fixture", readonly: true,
      async run(args) {
        const name = String(args.path);
        if (name === "first") await firstGate;
        else finishFirst();
        settled.push(name);
        return compressToolResult({ tool: "os.fs.read", status: "ok", output: name, details: { worldSnapshot: { digest: name, text: name } } });
      },
    });
    const calls = [
      { tool: "os.fs.read", args: { path: "first" } },
      { tool: "os.fs.read", args: { path: "second" } },
    ];
    const prepared = prepareStepInference(ctx, deps);
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const admission = prepareStepDispatch(ctx, deps, { kind: "batch", calls }, result(calls), policy);
    const batchOutcome = await executeBatch(toBatchInputs(admission.calls), deps.registry, {
      sessionId: ctx.session.id, workingDir: ctx.session.workingDir, stepIndex: ctx.stepIndex, signal: ctx.signal,
    });
    expect(settled).toEqual(["second", "first"]);
    const outcome = commitStepBatch({ ctx, deps, prompt: prepared.prompt, completion: result(calls), reasoning: "reasoning", admission, batchOutcome, stepDurationMs: 0, progressNote: null, trimmedBatchNotice: undefined, waveSplitNotice: undefined });
    expect(outcome.toolResults.map((entry) => entry.summary)).toEqual(["first", "second"]);
    expect(outcome.nextSession.worldSnapshot?.digest).toBe("second");
    expect(outcome.nextSession.latestResult?.summary).toBe("second");
    expect(outcome.nextSession.turns.filter((turn) => turn.kind === "assistant_tool_call").map((turn) => turn.args.path)).toEqual(["first", "second"]);
  });

  it("folds a project update in order and turns a refused one into the call's error (issue #39)", async () => {
    const { ctx, deps } = fixture();
    const brief = { kind: "brief", brief: { what: "A game", users: "Kids", how: "HTML", successCriteria: ["Runs"] }, draftedAfterUntrusted: false };
    const plan = { kind: "plan", milestones: [{ id: "m1", title: "Base", kind: "base" }], rows: [], detail: "compact" };
    for (const [name, update] of [["project.brief", brief], ["project.plan", plan]] as const) {
      deps.registry.register({
        name, description: "fixture", readonly: true,
        run: async () => compressToolResult({ tool: name, status: "ok", output: "drafted", details: { projectUpdate: update } }),
      });
    }
    const calls = [{ tool: "project.brief", args: {} }, { tool: "project.plan", args: {} }];
    const prepared = prepareStepInference(ctx, deps);
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const admission = prepareStepDispatch(ctx, deps, { kind: "batch", calls }, result(calls), policy);
    const batchOutcome = await executeBatch(toBatchInputs(admission.calls), deps.registry, {
      sessionId: ctx.session.id, workingDir: ctx.session.workingDir, stepIndex: ctx.stepIndex, signal: ctx.signal,
    });
    const outcome = commitStepBatch({ ctx, deps, prompt: prepared.prompt, completion: result(calls), reasoning: "reasoning", admission, batchOutcome, stepDurationMs: 0, progressNote: null, trimmedBatchNotice: undefined, waveSplitNotice: undefined });
    expect(outcome.nextSession.project).toMatchObject({ gate: { kind: "brief" }, brief: { status: "draft" } });
    expect(outcome.toolResults.map((r) => r.status)).toEqual(["ok", "error"]);
    expect(outcome.toolResults[1]!.summary).toMatch(/brief is not approved/);
    expect(outcome.nextSession.latestResult).toMatchObject({ tool: "project.plan", status: "error" });
    const results = outcome.nextSession.turns.filter((turn) => turn.kind === "tool_result");
    expect(results.at(-1)).toMatchObject({ status: "error" });
  });

  it("records the progress note before a cancelled batch raises its terminal failure", () => {
    const { ctx, deps, events } = fixture();
    const prepared = prepareStepInference(ctx, deps);
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const call = { tool: "os.fs.read", args: { path: "never ran" } };
    const note = { tool: "reply", args: { text: "progress" } };
    policy.setProgressNote(note);
    register(deps, call.tool);
    const admission = prepareStepDispatch(ctx, deps, { kind: "single", calls: [call] }, result([call]), policy);
    expect(() => commitStepBatch({
      ctx, deps, prompt: prepared.prompt, completion: result([call]), reasoning: "", admission,
      batchOutcome: { results: [{ batchIndex: 0, call, resourceClass: "pure_read", durationMs: 0, cancelled: true }], cancelled: true, loopSignals: [] },
      stepDurationMs: 0, progressNote: note, trimmedBatchNotice: undefined, waveSplitNotice: undefined,
    })).toThrow(CancelledError);
    expect(events.some((event) => event.type === "assistant_reply" && event.text === "progress")).toBe(true);
  });

  it.each(["local", "cloud"] as const)("preserves %s cancellation when an embedded milestone was reported", (mode) => {
    const { ctx, deps } = fixture();
    ctx.session.project = {
      gate: { kind: "none" },
      milestones: [{ id: "m1", title: "Base", kind: "base", state: "in_progress", runIds: ["run-1"], updatedAt: 0 }],
      plan: { status: "approved", version: 1, rows: [], detail: "compact", draftedAfterUntrusted: false, totals: { costUsd: null, ms: null, unknownCostRows: 0 } },
    };
    let saved = ctx.session;
    const commitSession = vi.fn((session: StepContext["session"]) => { saved = session; });
    const writeMilestoneReport = vi.fn(() => {
      expect(saved.project?.milestones[0]?.state).toBe("done");
    });
    deps.commitSession = commitSession;
    deps.writeMilestoneReport = writeMilestoneReport;
    const call = { tool: "project.milestone", args: {} };
    register(deps, call.tool);
    const completion = { ...result([call]), servedModelMode: { mode, source: "provider" as const, providerId: "test", modelId: null } };
    const { prompt } = prepareStepInference(ctx, deps);
    const policy = createStepBatchPolicy(ctx, deps, () => false);
    const admission = prepareStepDispatch(ctx, deps, { kind: "single", calls: [call] }, completion, policy);
    const compressed = compressToolResult({
      tool: call.tool, status: "ok", output: "saved result",
      details: { projectUpdate: { kind: "milestone", id: "m1", state: "done", summary: "Done" } },
    });
    expect(() => commitStepBatch({
      ctx, deps, prompt, completion, reasoning: "", admission,
      batchOutcome: { results: [{ batchIndex: 0, call, resourceClass: "pure_read", durationMs: 0, cancelled: false, compressed }], cancelled: true, loopSignals: [] },
      stepDurationMs: 0, progressNote: null, trimmedBatchNotice: undefined, waveSplitNotice: undefined,
    })).toThrow(CancelledError);
    expect(commitSession).toHaveBeenCalledTimes(mode === "cloud" ? 1 : 0);
    expect(writeMilestoneReport).toHaveBeenCalledTimes(mode === "cloud" ? 1 : 0);
    expect(saved.project?.milestones[0]?.state).toBe(mode === "cloud" ? "done" : "in_progress");
  });

  it("refuses wave splitting for invalid args even when the batch is entirely pure reads", () => {
    const { ctx, deps } = fixture();
    const config = getConfig();
    const cap = config.agent.maxParallelToolCalls;
    try {
      config.agent.maxParallelToolCalls = 1;
      const policy = createStepBatchPolicy(ctx, deps, () => false);
      const split = policy.trySplitPureReadWaves({ kind: "batch", calls: [
        { tool: "os.fs.read", args: { path: "/fixture/a" } },
        { tool: "os.fs.read", args: { path: 42 } },
      ] });
      expect(split).toBeNull();
      expect(policy.waveSplitNotice).toBeUndefined();
    } finally {
      config.agent.maxParallelToolCalls = cap;
    }
  });
});

it("masks configured-only dotenv owner values in committed session details",()=>{
 const dir=mkdtempSync(join(tmpdir(),"w52-step-config-")),value="FourthStepOwner_813kLmOpaque";
 const prior=process.env.ATOMIC_AGENT_API_KEY;delete process.env.ATOMIC_AGENT_API_KEY;
 const store=new SessionStore({dbFile:join(dir,"sessions.sqlite")});
 try{
 writeFileSync(join(dir,".env"),`ATOMIC_AGENT_API_KEY=${value}\n`);loadDotenvFromStateDir(dir);
 const {ctx,deps}=fixture();const call={tool:"os.fs.read",args:{path:"/fixture/file"}};register(deps,call.tool);
 const completion=result([call]),{prompt}=prepareStepInference(ctx,deps),policy=createStepBatchPolicy(ctx,deps,()=>false);
 const admission=prepareStepDispatch(ctx,deps,{kind:"single",calls:[call]},completion,policy);
 const compressed=compressToolResult({tool:call.tool,status:"ok",output:"read complete",details:{payload:{opaque:value}}});
 const outcome=commitStepBatch({ctx,deps,prompt,completion,reasoning:"",admission,batchOutcome:{results:[{batchIndex:0,call,resourceClass:"pure_read",durationMs:0,cancelled:false,compressed}],cancelled:false,loopSignals:[]},stepDurationMs:0,progressNote:null,trimmedBatchNotice:undefined,waveSplitNotice:undefined});
 store.save(outcome.nextSession);expect(JSON.stringify(store.load(ctx.session.id)?.latestResult)).not.toContain(value);
 }finally{store.close();clearProcessSecretsForTests();if(prior===undefined)delete process.env.ATOMIC_AGENT_API_KEY;else process.env.ATOMIC_AGENT_API_KEY=prior;rmSync(dir,{recursive:true,force:true});}
});
