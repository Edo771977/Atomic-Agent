import { normaliseOpenAiChatResponse } from "../../llm/provider/openai/openai-normalise-response.js";
import { measuredLegIdentity } from "./measurement-identity.js";
import { describe, expect, it } from "vitest";
import {
  addSpeedSample,
  legSpeeds,
  renderLegSpeedLine,
  sampleTokensPerSecond,
  workerSpeedSample,
  validSpeedSample,
} from "./leg-speed.js";
import { outcomeRowFor, parseOutcomeRow } from "./outcome-journal.js";
import { FusionTurnBudget } from "./turn-budget.js";
import type { AgentLoopEvent } from "../../agent/agent-contract.js";
import { WorkerRunCollector, type WorkerTaskResult } from "./worker-result.js";

function result(over: Partial<WorkerTaskResult> = {}): WorkerTaskResult {
  return {
    id: "t1",
    title: "t1",
    status: "ok",
    reply: "done",
    stepCount: 3,
    durationMs: 10_000,
    tools: { calls: 1, errors: 0, writes: 1, byTool: {} },
    usage: { promptTokens: 1000, completionTokens: 60, totalTokens: 1060 },
    ...over,
  };
}

describe("workerSpeedSample", () => {
  it("divides output tokens by the time the model spent producing them", () => {
    // A 60 s task that spent 50 s in tool runs: 60 tokens in 10 s of
    // generation is 6 tok/s, not the 1 tok/s the task clock would say.
    const sample = workerSpeedSample(
      result({ durationMs: 60_000, generation: { tokens: 60, ms: 10_000 } }),
    );
    expect(sample).toEqual({ tokens: 60, ms: 10_000, tasks: 1 });
    expect(sampleTokensPerSecond(sample!)).toBe(6);
  });

  it("measures nothing without generation, without tokens, on too little of it, or on a task that did not end ok", () => {
    expect(workerSpeedSample(result())).toBeNull();
    expect(
      workerSpeedSample(result({ generation: { tokens: 0, ms: 5_000 } })),
    ).toBeNull();
    expect(
      workerSpeedSample(result({ generation: { tokens: 60, ms: 500 } })),
    ).toBeNull();
    for (const status of ["timeout", "failed", "cancelled", "max_steps"] as const) {
      expect(
        workerSpeedSample(
          result({ status, generation: { tokens: 60, ms: 10_000 } }),
        ),
      ).toBeNull();
    }
  });
});

describe("WorkerRunCollector generation time", () => {
  function completion(over: {
    completionTokens?: number;
    predictedMs?: number;
    predictedTokens?: number;
  }) {
    return {
      type: "llm_event",
      event: {
        type: "llm_completed",
        completion: {
          content: "",
          reasoningContent: "",
          stop: true,
          truncated: false,
          cacheHitTokens: 0,
          slotId: 0,
          modelId: null,
          timing: {
            promptMs: 0,
            predictedMs: over.predictedMs ?? 0,
            promptTokens: 0,
            predictedTokens: over.predictedTokens ?? 0,
          },
          ...(over.completionTokens === undefined
            ? {}
            : {
                usage: {
                  promptTokens: 100,
                  completionTokens: over.completionTokens,
                  totalTokens: 100 + over.completionTokens,
                },
              }),
        },
      },
    } as unknown as AgentLoopEvent;
  }
  const promptBuilt = {
    type: "llm_event",
    event: { type: "prompt_built", prompt: {}, slotId: 0 },
  } as unknown as AgentLoopEvent;
  const finish = (c: WorkerRunCollector) =>
    c.finish({
      id: "t",
      title: "t",
      reason: null,
      stepCount: 2,
      durationMs: 60_000,
    });

  it("sums the server's decode time per completion, leaving tool time out", () => {
    let clock = 0;
    const c = new WorkerRunCollector({ now: () => clock });
    c.observe(promptBuilt);
    clock += 30_000; // prefill + decode wall time, decode stated below
    c.observe(completion({ predictedTokens: 40, predictedMs: 8_000 }));
    clock += 20_000; // a tool run: not generation
    c.observe(promptBuilt);
    clock += 5_000;
    c.observe(completion({ predictedTokens: 20, predictedMs: 2_000 }));
    expect(finish(c).generation).toEqual({ tokens: 60, ms: 10_000, basis: "decode" });
  });

  it("falls back to the request's wall time when the provider states no decode time", () => {
    let clock = 0;
    const c = new WorkerRunCollector({ now: () => clock });
    c.observe(promptBuilt);
    clock += 2_000;
    c.observe(completion({ completionTokens: 96 }));
    clock += 40_000; // tools
    expect(finish(c).generation).toEqual({ tokens: 96, ms: 2_000, basis: "request-wall" });
  });
});

describe("leg averages", () => {
  it("two workers with known tokens and time give the token-weighted mean of their leg", () => {
    // 60 tokens in 10 s and 120 tokens in 20 s: 180 tokens / 30 s = 6 tok/s.
    let local = addSpeedSample(undefined, { tokens: 60, ms: 10_000, tasks: 1 });
    local = addSpeedSample(local, { tokens: 120, ms: 20_000, tasks: 1 });
    const speeds = legSpeeds(
      new Map([
        ["local qwen", local],
        ["cloud gpt-5-mini", { tokens: 960, ms: 20_000, tasks: 1 }],
      ]),
    );
    expect(speeds).toEqual([
      { label: "local qwen", tokensPerSecond: 6, tasks: 2 },
      { label: "cloud gpt-5-mini", tokensPerSecond: 48, tasks: 1 },
    ]);
    expect(renderLegSpeedLine(speeds)).toBe(
      "\n\nMeasured speed this turn: local qwen 6 tok/s (2 tasks), cloud gpt-5-mini 48 tok/s (1 task). Size the next tasks from these.",
    );
  });

  it("renders nothing when nothing was measured", () => {
    expect(renderLegSpeedLine([])).toBe("");
  });

  it("keeps one turn's speeds per session and starts over with the next turn", () => {
    const budget = new FusionTurnBudget(() => 0);
    budget.begin("s1");
    budget.noteSpeed("s1", "local qwen", { tokens: 61, ms: 10_000, tasks: 1 });
    expect(budget.speeds("s1")).toEqual([
      { label: "local qwen", tokensPerSecond: 6.1, tasks: 1 },
    ]);
    expect(budget.speeds("s2")).toEqual([]);
    budget.begin("s1");
    expect(budget.speeds("s1")).toEqual([]);
  });
});

describe("outcome log row", () => {
  it("carries the measured speed when there is one, and leaves it out otherwise", () => {
    const measured = outcomeRowFor({
      providerId: "local-llama",
      result: result({ generation: { tokens: 60, ms: 10_000 } }),
      task: undefined,
      leg: "local",
      model: "qwen",
      costUsd: null,
      at: 1,
    });
    expect(measured.tokensPerSecond).toBe(6);
    const unmeasured = outcomeRowFor({
      result: result(),
      task: undefined,
      leg: "local",
      model: "qwen",
      costUsd: null,
      at: 1,
    });
    expect(unmeasured).not.toHaveProperty("tokensPerSecond");
  });
});

describe("W40.2a fork measurement boundaries", () => {
  it("round-trips the timing basis beside the optional journal speed", () => {
    const row = outcomeRowFor({ result: result({ generation: Object.assign({ tokens: 60, ms: 2_000 }, { basis: "request-wall" as const }) }),
      task: undefined, leg: "cloud", providerId: "cloud", model: "model", costUsd: null, at: 1 });
    expect(parseOutcomeRow(JSON.stringify(row))).toMatchObject({ tokensPerSecond: 30, speedBasis: "request-wall" });
  });

  it("does not trust malformed optional speeds in an otherwise valid journal row", () => {
    const row = outcomeRowFor({ result: result(), task: undefined, leg: "local", model: "model", costUsd: null, at: 1 });
    const parsed = parseOutcomeRow(JSON.stringify({ ...row, tokensPerSecond: "not a number", speedBasis: "guessed" }));
    expect(parsed).not.toBeNull();
    expect(parsed).not.toHaveProperty("tokensPerSecond");
    expect(parsed).not.toHaveProperty("speedBasis");
  });

  it("does not label a mixed escalation as one worker leg", () => {
    expect(workerSpeedSample(result({ generation: { tokens: 60, ms: 10_000 }, escalations: 1 }))).toBeNull();
    expect(workerSpeedSample(result({ generation: { tokens: 60, ms: 10_000 }, escalationRerun: { providerId: "strong", model: "other", requestedModel: "other" } }))).toBeNull();
  });

  it("keeps invalid samples and overflowing sums out of turn averages", () => {
    const budget = new FusionTurnBudget(() => 0);
    budget.begin("s");
    budget.noteSpeed("s", "bad", { tokens: Number.NaN, ms: 2_000, tasks: 1 });
    expect(budget.speeds("s")).toEqual([]);
    budget.noteSpeed("s", "large", { tokens: Number.MAX_VALUE, ms: 2_000, tasks: 1 });
    budget.noteSpeed("s", "large", { tokens: Number.MAX_VALUE, ms: 2_000, tasks: 1 });
    expect(budget.speeds("s").every(s => Number.isFinite(s.tokensPerSecond))).toBe(true);
  });
});


describe("W40.2a R3 journal provenance", () => {
  it("omits only new metrics when a provider identity is unsafe or unavailable", () => {
    for (const speedProviderId of [undefined, "/private/provider", "x".repeat(65)]) {
      const input = { task: undefined, leg: "cloud" as const, model: "shared", costUsd: null, at: 1,
        ...{ providerId: speedProviderId } };
      const measured = outcomeRowFor({ ...input, result: result({ generation: { tokens: 60, ms: 2_000, basis: "decode" } }) });
      expect(measured).not.toHaveProperty("tokensPerSecond");
      expect(measured).not.toHaveProperty("speedBasis");
      expect(measured).toEqual(outcomeRowFor({ ...input, result: result() }));
    }
  });
});


describe("W40.2a R5 numeric measurements", () => {
  it.each([1.5, Number.MAX_VALUE, Number.MAX_SAFE_INTEGER + 2])("rejects unsafe output token counts %s", tokens => {
    expect(workerSpeedSample(result({ generation: { tokens, ms: 2_000 } }))).toBeNull();
    expect(validSpeedSample({ tokens, ms: 2_000, tasks: 1 })).toBe(false);
  });

  it("keeps unsafe counts and sums out of the turn map", () => {
    const budget = new FusionTurnBudget(() => 0); budget.begin("s");
    budget.noteSpeed("s", "fractional", { tokens: 1.5, ms: 2_000, tasks: 1 });
    expect(budget.speeds("s")).toEqual([]);
    expect(validSpeedSample(addSpeedSample({ tokens: Number.MAX_SAFE_INTEGER, ms: 2_000, tasks: 1 },
      { tokens: 2, ms: 2_000, tasks: 1 }))).toBe(false);
  });

  it("persists a positive sub-decimal rate and rounds only its display", () => {
    const sample = { tokens: 1, ms: 30_000, tasks: 1 };
    expect(sampleTokensPerSecond(sample)).toBeCloseTo(1 / 30, 15);
    const row = outcomeRowFor({ result: result({ generation: sample }), task: undefined, leg: "local",
      providerId: "local", model: "model", costUsd: null, at: 1 });
    expect(parseOutcomeRow(JSON.stringify(row))?.tokensPerSecond).toBeCloseTo(1 / 30, 15);
    expect(renderLegSpeedLine(legSpeeds(new Map([["local:model", sample]])))).toContain("<0.1 tok/s");
    const precise = { tokens: 123, ms: 2_000, tasks: 1 };
    expect(legSpeeds(new Map([["local:model", precise]]))[0]?.tokensPerSecond).toBe(61.5);
    expect(renderLegSpeedLine(legSpeeds(new Map([["local:model", precise]])))).toContain("62 tok/s");
  });
});


describe("W40.2a R8 automatic adapter fallback", () => {
  it.each(["openrouter/auto", "openrouter"])("omits an automatic adapter default with configured label %s while retaining accounting", model => {
    let clock = 0;
    const collector = new WorkerRunCollector({ now: () => clock });
    collector.observe({ type: "llm_event", event: { type: "prompt_built", prompt: {}, slotId: -1 } } as AgentLoopEvent);
    clock += 2_000;
    const completion = normaliseOpenAiChatResponse({
      choices: [{ message: { content: "fixture" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 40, completion_tokens: 60, total_tokens: 100 },
    }, "openrouter/auto");
    expect(completion.modelId).toBe("openrouter/auto");
    collector.observe({ type: "llm_event", event: { type: "llm_completed", completion } });
    const finished = collector.finish({ id: "adapter", title: "adapter", reason: "reply", stepCount: 1, durationMs: 2_000 });
    expect(finished.status).toBe("ok");
    expect(finished.usage).toMatchObject({ promptTokens: 40, completionTokens: 60, totalTokens: 100 });
    expect(finished.generation).toBeUndefined();
    expect(measuredLegIdentity("openrouter", model, `openrouter:${model}`, finished.generation?.modelKey)).toBeNull();
    const row = outcomeRowFor({ result: finished, task: undefined, providerId: "openrouter", model, leg: "cloud", costUsd: null, at: 1 });
    expect(row.outputTokens).toBe(60);
    expect(row).not.toHaveProperty("tokensPerSecond");
    expect(row).not.toHaveProperty("speedIdentity");
  });

  it("retains distinct genuinely reported model labels through the same normalizer", () => {
    const rows = ["vendor/fast", "vendor/slow"].map(model => {
      let clock = 0;
      const collector = new WorkerRunCollector({ now: () => clock });
      collector.observe({ type: "llm_event", event: { type: "prompt_built", prompt: {}, slotId: -1 } } as AgentLoopEvent);
      clock += 30_000;
      collector.observe({ type: "llm_event", event: { type: "llm_completed", completion: normaliseOpenAiChatResponse({ model,
        choices: [{ message: { content: "fixture" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 40, completion_tokens: 1, total_tokens: 41 },
      }, "openrouter/auto") } });
      const finished = collector.finish({ id: "reported", title: "reported", reason: "reply", stepCount: 1, durationMs: 30_000 });
      return outcomeRowFor({ result: finished, task: undefined, providerId: "openrouter", model: "openrouter/auto", leg: "cloud", costUsd: null, at: 1 });
    });
    expect(rows.every(row => row.tokensPerSecond === 1 / 30 && row.speedProviderId === "openrouter")).toBe(true);
    expect(rows[0]?.speedIdentity).not.toBe(rows[1]?.speedIdentity);
    expect(rows.every(row => parseOutcomeRow(JSON.stringify(row))?.tokensPerSecond === 1 / 30)).toBe(true);
  });
});
