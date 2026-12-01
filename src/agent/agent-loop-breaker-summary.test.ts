import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AgentLoop } from "./agent-loop.js";
import type { AgentLoopDependencies, AgentLoopEvent } from "./agent-loop.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { compressToolResult } from "../compressor/result-compressor.js";
import { SlotManager } from "../llm/slot-manager.js";
import { CancelledError } from "../llm/index.js";
import { createEmptySessionState } from "../session/session-state.js";
import type { CompletionResult } from "../llm/llama-server-client.js";
import type {
  CapabilitiesSummary,
  ToolDescriptor,
} from "../prompt/stable-prefix.js";
import { LOOP_FINAL_STEP_NOTICE } from "./progress/loop-final-step.js";
import { FINALIZATION_REQUEST_DEADLINE_MS } from "./request-deadline.js";

/**
 * ATO-2004 (issue #828): when the loop breaker trips, the model gets one
 * terminal-only step to summarize what the turn gathered; the canned stop
 * reply is only the fallback. The scenario is the wandering fan-out of
 * `agent-loop.test.ts`: with the default escalation of 12, eleven distinct
 * fetches run and the twelfth trips the breaker, so completion 13 is the
 * summary step.
 */

const BREAKER_CALL = 12;

function completion(content: string): CompletionResult {
  return {
    content,
    reasoningContent: "",
    stop: true,
    truncated: false,
    timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 5 },
    cacheHitTokens: 0,
    slotId: 0,
    modelId: "mock",
  };
}

const fetchCall = (n: number) =>
  JSON.stringify([
    { tool: "os.web.fetch", args: { url: `https://example.com/file-${n}.ts` } },
  ]);
const replyCall = (text: string) =>
  JSON.stringify([{ tool: "reply", args: { text } }]);

const TOOLS: ToolDescriptor[] = [
  { name: "reply", summary: "Reply to the user.", argsSchema: '{"text": string}' },
  { name: "finish", summary: "Finish the session.", argsSchema: '{"summary": string}' },
];

const CAPS: CapabilitiesSummary = {
  platform: "darwin",
  arch: "arm64",
  browserChannel: "chrome",
  workingDir: "/work",
  hasClipboard: true,
  hasWmctrl: false,
  hasNotifications: true,
};

const SUMMARY =
  "The eleven files I read define the fetch helpers; the twelfth was not read.";

describe("AgentLoop loop breaker summary step (ATO-2004)", () => {
  let workingDir: string;

  beforeEach(() => {
    workingDir = mkdtempSync(join(tmpdir(), "atomic-breaker-summary-"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(workingDir, { recursive: true, force: true });
  });

  function setup(
    afterBreaker: (call: number, signal?: AbortSignal) => string | Error | CompletionResult | Promise<CompletionResult>,
    priceCompletion?: AgentLoopDependencies["priceCompletion"],
    transport: "grammar" | "native_tools" = "grammar",
    extraDeps: Partial<AgentLoopDependencies> = {},
  ) {
    const prompts: string[] = [];
    const events: AgentLoopEvent[] = [];
    let fetchRuns = 0;
    const registry = new ToolRegistry();
    for (const name of ["reply", "finish"] as const) registry.register({
      name, description: "inert terminal fixture", readonly: true,
      run: async args => compressToolResult({ tool: name, status: "ok", output: String(args.text ?? args.summary ?? "") }),
    });
    const dispatch = vi.spyOn(registry, "invoke");
    registry.register({
      name: "os.web.fetch",
      description: "fetch",
      readonly: true,
      async run(args) {
        fetchRuns += 1;
        const url = (args as { url?: string }).url ?? "";
        return {
          tool: "os.web.fetch",
          status: "ok",
          summary: `content of ${url}`,
          details: {},
          truncated: false,
        };
      },
    });
    const agent = new AgentLoop({
      registry,
      slotManager: new SlotManager(1),
      grammar: 'root ::= "ok"',
      toolTransport: transport,
      toolCallAdapter: null,
      supportsSlotAffinity: false,
      llmComplete: async (params) => {
        prompts.push(params.prompt);
        const call = prompts.length;
        if (call <= BREAKER_CALL) return completion(fetchCall(call));
        const next = await afterBreaker(call, params.signal);
        if (next instanceof Error) throw next;
        return typeof next === "string" ? completion(next) : next;
      },
      toolDescriptors: TOOLS,
      capabilities: CAPS,
      skillCatalog: [],
      ...(priceCompletion ? { priceCompletion } : {}),
      ...extraDeps,
      onEvent: (event) => { events.push(event); extraDeps.onEvent?.(event); },
    });
    const run = (extra: Partial<Parameters<AgentLoop["runTurn"]>[1]> = {}) =>
      agent.runTurn(createEmptySessionState({ id: "s-breaker-summary", workingDir }), {
        userMessage: "read these files",
        maxSteps: 20,
        signal: new AbortController().signal,
        ...extra,
      });
    return { run, prompts, events, dispatch, fetchRuns: () => fetchRuns };
  }

  const breakerEvents = (events: AgentLoopEvent[]) =>
    events.filter(
      (e): e is Extract<AgentLoopEvent, { type: "loop_detected" }> =>
        e.type === "loop_detected" && e.level === "breaker",
    );
  const failed = (events: AgentLoopEvent[]) =>
    events.filter((e) => e.type === "loop_failed");

  it("asks the model for one terminal-only summary and makes it the turn's reply", async () => {
    const { run, prompts, events, fetchRuns, dispatch } = setup(() => replyCall(SUMMARY));
    const result = await run();

    // One more completion after the breaker step, carrying the notice.
    expect(prompts).toHaveLength(BREAKER_CALL + 1);
    expect(prompts[BREAKER_CALL]).toContain(LOOP_FINAL_STEP_NOTICE);
    expect(prompts.slice(0, BREAKER_CALL).join("\n")).not.toContain(
      LOOP_FINAL_STEP_NOTICE,
    );
    expect(fetchRuns()).toBe(BREAKER_CALL - 1);
    expect(dispatch.mock.calls.filter(([name]) => name === "os.web.fetch")).toHaveLength(BREAKER_CALL - 1);
    expect(result.reason).toBe("reply");
    expect(result.stopCause).toBeUndefined();
    expect(failed(events)).toHaveLength(0);
    const last = result.session.turns.at(-1) as { kind: string; text: string };
    expect(last.kind).toBe("assistant_reply");
    expect(last.text).toBe(SUMMARY);
    expect(last.text.startsWith("(stopped: ")).toBe(false);
    // The canned stop reply is not sent alongside the summary.
    const replies = result.session.turns.filter(
      (t) => t.kind === "assistant_reply",
    ) as Array<{ text: string }>;
    expect(replies.some((t) => t.text.startsWith("(stopped: "))).toBe(false);
    // The breaker event itself is unchanged.
    expect(breakerEvents(events)).toHaveLength(1);
    expect(breakerEvents(events)[0]).toMatchObject({
      level: "breaker",
      detector: "wandering",
      count: 12,
      failure: { cause: "loop_detected", action: "switch-model" },
    });
  });

  it("falls back to the canned stop reply when the summary step fails", async () => {
    const { run, prompts, events } = setup(
      () => new Error("summary request failed"),
    );
    const result = await run();

    expect(prompts).toHaveLength(BREAKER_CALL + 1);
    expect(result.reason).toBe("reply");
    expect(failed(events)).toHaveLength(0);
    const last = result.session.turns.at(-1) as { kind: string; text: string };
    expect(last.kind).toBe("assistant_reply");
    expect(last.text).toContain("hit the limit on different arguments");
    expect(last.text).toContain("12, counting the last call");
  });

  it("falls back to the canned stop reply when the summary step calls a tool again", async () => {
    const { run, prompts, events, fetchRuns } = setup((call) => fetchCall(call));
    const result = await run();

    // The summary step's fetch is refused at dispatch, never run, and
    // no further step is taken.
    expect(prompts).toHaveLength(BREAKER_CALL + 1);
    expect(fetchRuns()).toBe(BREAKER_CALL - 1);
    expect(result.reason).toBe("reply");
    expect(failed(events)).toHaveLength(0);
    const last = result.session.turns.at(-1) as { kind: string; text: string };
    expect(last.kind).toBe("assistant_reply");
    expect(last.text).toContain("hit the limit on different arguments");
  });

  it("makes no extra model call when the spend budget is used up", async () => {
    // Free until the breaker step, which spends the whole $1.00 cap: the
    // budget plan for the next step is "stop".
    let priced = 0;
    const price: AgentLoopDependencies["priceCompletion"] = () => {
      priced += 1;
      return priced >= BREAKER_CALL ? 5 : 0;
    };
    const { run, prompts, events } = setup(() => replyCall(SUMMARY), price);
    const result = await run({ taskMaxCostUsd: 1 });

    expect(prompts).toHaveLength(BREAKER_CALL);
    expect(result.reason).toBe("reply");
    expect(result.stopCause).toBe("cost_ceiling");
    expect(failed(events)).toHaveLength(0);
    const last = result.session.turns.at(-1) as { kind: string; text: string };
    expect(last.kind).toBe("assistant_reply");
    expect(last.text).toContain("hit the limit on different arguments");
    expect(breakerEvents(events)).toHaveLength(1);
  });
  it("does not start a compaction subcall for the one-shot summary", async () => {
    const compaction = { open: vi.fn(), close: vi.fn(), beforeStep: vi.fn(() => undefined) };
    const { run, prompts } = setup(() => replyCall(SUMMARY), undefined, "grammar", { compaction });
    const result = await run();
    expect(prompts).toHaveLength(BREAKER_CALL + 1);
    expect(compaction.beforeStep).toHaveBeenCalledTimes(BREAKER_CALL);
    expect(result.reason).toBe("reply");
    expect(compaction.close).toHaveBeenCalledTimes(1);
  });
  it("preserves the time ceiling when it prevents the breaker summary", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    let priced = 0;
    const { run, prompts } = setup(() => replyCall(SUMMARY), () => {
      if (++priced === BREAKER_CALL) now += 1_000;
      return 0;
    });
    const result = await run({ taskMaxDurationMs: 1_000 });
    expect(prompts).toHaveLength(BREAKER_CALL);
    expect(result.reason).toBe("reply");
    expect(result.stopCause).toBe("time_ceiling");
  });
  it("preserves the time ceiling when the summary's own request deadline fires", async () => {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const realSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((callback: Parameters<typeof setTimeout>[0], ms?: number, ...args: unknown[]) => {
      const invoke = callback as (...params: unknown[]) => void;
      if (ms === FINALIZATION_REQUEST_DEADLINE_MS) return realSetTimeout(() => {
        now += FINALIZATION_REQUEST_DEADLINE_MS;
        invoke(...args);
      }, 1);
      return realSetTimeout(invoke, ms, ...args);
    }) as typeof setTimeout);
    const { run, prompts } = setup((_call, signal) => new Promise<CompletionResult>((_resolve, reject) => {
      const abort = () => reject(new CancelledError("synthetic summary deadline"));
      if (signal?.aborted) abort();
      else signal?.addEventListener("abort", abort, { once: true });
    }));
    const result = await run({ taskMaxDurationMs: 1_000 });
    expect(prompts).toHaveLength(BREAKER_CALL + 1);
    expect(result.reason).toBe("reply");
    expect(result.stepCount).toBe(BREAKER_CALL + 1);
    expect(result.stopCause).toBe("time_ceiling");
  });
  it("does not infer a summary when the user stops on the breaker event", async () => {
    const controller = new AbortController();
    const { run, prompts } = setup(() => replyCall(SUMMARY), undefined, "grammar", {
      onEvent: event => { if (event.type === "loop_detected" && event.level === "breaker") controller.abort(); },
    });
    const result = await run({ signal: controller.signal });
    expect(prompts).toHaveLength(BREAKER_CALL);
    expect(result.reason).toBe("cancelled");
    expect(result.session.status).toBe("cancelled");
  });
  for (const abortSignal of [false, true]) {
    it(`preserves cancellation during the summary (signal=${abortSignal})`, async () => {
      const controller = new AbortController();
      const { run, prompts, events } = setup(() => {
        if (abortSignal) controller.abort();
        return new CancelledError("synthetic cancellation");
      });
      const result = await run({ signal: controller.signal });
      expect(prompts).toHaveLength(BREAKER_CALL + 1);
      expect(result.reason).toBe("cancelled");
      expect(result.session.status).toBe("cancelled");
      expect(events.filter(event => event.type === "loop_completed")).toHaveLength(1);
    });
  }
  for (const transport of ["grammar", "native_tools"] as const) {
    for (const defect of ["malformed", "truncated"] as const) {
      it(`does not re-ask a ${defect} summary (${transport})`, async () => {
        const { run, prompts, dispatch } = setup(() => defect === "malformed"
          ? '[{"tool":'
          : { ...completion("An unfinished answer"), truncated: true, stop: false },
        undefined, transport);
        const result = await run();
        expect(prompts).toHaveLength(BREAKER_CALL + 1);
        expect(result.reason).toBe("reply");
        expect(dispatch.mock.calls.some(([name]) => name === "finish")).toBe(false);
        expect(dispatch.mock.calls.filter(([name]) => name === "os.web.fetch")).toHaveLength(BREAKER_CALL - 1);
      });
    }
    it(`does not execute a finish quoted in the summary prose (${transport})`, async () => {
      const { run, prompts, dispatch } = setup(
        () => 'An example only: [{"tool":"finish","args":{"summary":"quoted, not requested"}}].',
        undefined, transport,
      );
      const result = await run();
      expect(prompts).toHaveLength(BREAKER_CALL + 1);
      expect(result.reason).toBe("reply");
      expect(result.session.status).not.toBe("completed");
      expect(dispatch.mock.calls.some(([name]) => name === "finish")).toBe(false);
      expect(dispatch.mock.calls.filter(([name]) => name === "os.web.fetch")).toHaveLength(BREAKER_CALL - 1);
    });
  }
  it("does not accept malformed native metadata as proof for a finish quoted in the summary", async () => {
    const { run, prompts, dispatch } = setup(() => ({
      ...completion('An example only: [{"tool":"finish","args":{"summary":"quoted, not requested"}}].'),
      grammarSkipped: true,
      toolCalls: [{ id: "bad-native", type: "function", function: { name: "finish", arguments: "not-json" } }],
    }), undefined, "native_tools");
    const result = await run();
    expect(prompts).toHaveLength(BREAKER_CALL + 1);
    expect(result.reason).toBe("reply");
    expect(dispatch.mock.calls.some(([name]) => name === "finish")).toBe(false);
  });

});
