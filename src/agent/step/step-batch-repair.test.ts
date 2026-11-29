import { describe, expect, it, vi } from "vitest";
import { compressToolResult } from "../../compressor/result-compressor.js";
import type { ToolCallBatch } from "../../llm/grammar/tool-call-grammar.js";
import type { CompletionResult } from "../../llm/llama-server-client.js";
import { PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE, GEMMA4_THINK_PROFILE } from "../../llm/model-profile.js";
import { buildGrammar } from "../../llm/grammar/build-grammar.js";
import { gbnfAccepts } from "../../llm/grammar/gbnf-test-helpers.js";
import { createStreamParser } from "../../llm/grammar/stream-parser.js";
import { checkProfileGrammarAligned } from "../../llm/profile-invariants.js";
import { extractGrammarFailureTags } from "../../error-reporting/grammar-failure-tag.js";
import { parseDepsFor, tryParseToolCalls } from "./step-parsing.js";
import { GrammarError } from "../../llm/reliability/llm-failures.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import type { StepBatchPolicy } from "./step-batch-policy.js";
import { finishStepBatchRepair } from "./step-batch-parsing.js";
import type { StepContext, StepDependencies } from "./step-contract.js";
import type { PreparedStepInference } from "./step-inference.js";
import type { ToolCallTransport } from "../../llm/provider/completion-types.js";

function registryWith(...names: string[]): ToolRegistry {
  const registry = new ToolRegistry();
  for (const name of names) {
    registry.register({
      name,
      description: name,
      readonly: true,
      run: async () => compressToolResult({ tool: name, status: "ok", output: "" }),
    });
  }
  return registry;
}

/** The repair completion `content` handed to `finishStepBatchRepair`. */
function repair(content: string, extra: Partial<CompletionResult> = {}, toolTransport: ToolCallTransport = "grammar") {
  const log = () => {};
  const ctx = { session: { id: "s-1" }, stepIndex: 1, toolDescriptors: [] } as unknown as StepContext;
  const deps = {
    llmComplete: vi.fn(() => { throw new Error("unexpected inference during repair parsing"); }),
    profile: PLAIN_INSTRUCT_PROFILE,
    toolTransport,
    toolCallAdapter: null,
    registry: registryWith("os.fs.read", "reply"),
    logger: { info: log, warn: log, error: log, debug: log },
  } as unknown as StepDependencies;
  const prepared = { stepDescriptors: [], stepToolDescriptors: [], thinkingOff: false } as unknown as PreparedStepInference;
  const policy = {
    takeProgressNote: (batch: ToolCallBatch) => ({ batch, note: undefined }),
    setProgressNote: () => {},
    trySplitPureReadWaves: () => null,
    tryTrimApprovalGated: () => null,
  } as unknown as StepBatchPolicy;
  const completion = {
    content,
    reasoningContent: "",
    stop: true,
    truncated: false,
    ...extra,
  } as unknown as CompletionResult;
  const retryParseDeps = parseDepsFor(completion, deps);
  const result = finishStepBatchRepair(
    { ctx, deps, prepared, completion, policy, assumesOpenReasoning: () => false },
    completion,
    retryParseDeps,
  );
  expect(deps.llmComplete).not.toHaveBeenCalled();
  return result;
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error("expected a throw");
}

describe("finishStepBatchRepair on a repair served without the grammar (ATO-2422)", () => {
  it.each([true, undefined] as const)("rejects a bare call object in repair (grammarSkipped=%s)", (grammarSkipped) => {
    expect(repair('{"tool":"os.fs.read","args":{"path":"example.txt"}}', { grammarSkipped }).batch.calls)
      .toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
  });

  it.each([true, undefined] as const)("accepts a complete production array in repair (grammarSkipped=%s)", (grammarSkipped) => {
    expect(repair('[{"tool":"os.fs.read","args":{"path":"example.txt"}}]', { grammarSkipped }).batch.calls)
      .toEqual([{ tool: "os.fs.read", args: { path: "example.txt" } }]);
  });

  it("accepts the foreign tool_calls array only when the grammar was skipped", () => {
    const body = '{"tool_calls":[{"name":"os.fs.read","arguments":{"path":"example.txt"}}]}';
    expect(repair(body, { grammarSkipped: true }).batch.calls)
      .toEqual([{ tool: "os.fs.read", args: { path: "example.txt" } }]);
    expect(repair(body).batch.calls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
  });

  const proseCalls = [
    'Example: [{"tool":"os.fs.read","args":{"path":"example.txt"}}] Do not run it.',
    'Example: {"tool":"os.fs.read","args":{"path":"example.txt"}} Do not run it.',
    'Example: ```json\n[{"tool":"os.fs.read","args":{"path":"example.txt"}}]\n```',
  ];
  it.each(["grammar", "native_tools"].flatMap((toolTransport) =>
    ([undefined, true] as const).flatMap((grammarSkipped) => proseCalls.map((answer) => ({
      toolTransport: toolTransport as ToolCallTransport, grammarSkipped, answer,
    }))),
  ))("returns exactly a reply for a call embedded in repair prose ($toolTransport, grammarSkipped=$grammarSkipped): $answer", ({ toolTransport, grammarSkipped, answer }) => {
    const parsed = repair(answer, { grammarSkipped }, toolTransport);
    expect(parsed.batch.calls).toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
  });

  it("recovers a complete native content array in repair without grammarSkipped", () => {
    expect(repair('[{"tool":"os__fs__read","args":{"path":"example.txt"}}]', {}, "native_tools").batch.calls)
      .toEqual([{ tool: "os.fs.read", args: { path: "example.txt" } }]);
  });

  it("keeps structured native calls authoritative over prose in repair", () => {
    expect(repair(proseCalls[0]!, {
      toolCalls: [{ id: "call-1", type: "function", function: { name: "os__fs__read", arguments: '{"path":"actual.txt"}' } }],
    }, "native_tools").batch.calls).toMatchObject([{ tool: "os.fs.read", args: { path: "actual.txt" } }]);
  });

  it("rejects a bare object recovered from native content in repair", () => {
    expect(repair('{"tool":"os__fs__read","args":{"path":"example.txt"}}', {}, "native_tools").batch.calls)
      .toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
  });

  it("preserves ordinary repair prose without a call-shaped value", () => {
    expect(repair("The file has three lines.").batch.calls)
      .toEqual([{ tool: "reply", args: { text: "The file has three lines." } }]);
  });

  it("preserves literal call-shaped JSON inside a valid explicit repair reply", () => {
    const answer = proseCalls[0]!;
    expect(repair(JSON.stringify([{ tool: "reply", args: { text: answer } }])).batch.calls)
      .toEqual([{ tool: "reply", args: { text: answer } }]);
  });

  it("reads prose that opens with [ as the reply, like the first parse does", () => {
    // Before ATO-2422 this body ended the step: `replyFallbackBatch`
    // refuses any body that opens with `[` or `{`.
    const answer = "[1] The docs say {x} is a set.";
    const parsed = repair(answer, { grammarSkipped: true });
    expect(parsed.batch.calls).toEqual([{ tool: "reply", args: { text: answer } }]);
  });

  it("uses the neutral reply for a truncated repair array without echoing it", () => {
    expect(repair('[{"tool":"os.fs.read","args":', { grammarSkipped: true }).batch.calls)
      .toEqual([{ tool: "reply", args: { text: "The model produced a malformed tool call." } }]);
  });

  it("still fails a reasoning-only repair body, tagged as repair_failed without the grammar", () => {
    const err = thrown(() => repair('<think>only reasoning', { grammarSkipped: true }));
    expect(err).toBeInstanceOf(GrammarError);
    const grammar = err as GrammarError;
    expect(grammar.path).toBe("repair_failed");
    expect(grammar.transport).toBe("grammar");
    expect(grammar.grammarSkipped).toBe(true);
  });

  it("keeps the grammar path as it was: a [-led body under the grammar fails, grammar_skipped no", () => {
    const err = thrown(() => repair("[1] The docs say {x} is a set."));
    expect(err).toBeInstanceOf(GrammarError);
    expect(extractGrammarFailureTags(err)).toEqual({ grammar_path: "repair_failed", grammar_skipped: "no" });
  });

  it.each([PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE, GEMMA4_THINK_PROFILE])(
    "agrees on one production array across grammar, profile, stream and both transports: $id", async (profile) => {
      const array = '[{"tool":"reply","args":{"text":"same example"}}]';
      const prefix = profile.id === "qwen-think" ? 'reason</think>\n'
        : profile.id === "gemma4-think" ? '<|channel>thought\nreason<channel|>\n' : '';
      const content = prefix + array;
      const grammar = await buildGrammar(profile);
      expect(checkProfileGrammarAligned(profile, grammar)).toEqual([]);
      expect(gbnfAccepts(grammar, "root", content)).toBe(true);
      expect(gbnfAccepts(grammar, "root", prefix + array.slice(1, -1))).toBe(false);
      const stream = createStreamParser({
        preOpenedThink: profile.id === "qwen-think",
        ...(profile.reasoningStyle !== "none" ? { reasoningOpenTag: profile.reasoningOpenTag, reasoningCloseTag: profile.reasoningCloseTag } : {}),
      });
      const events = [...content].flatMap((char) => stream.push(char));
      events.push(...stream.end());
      expect(events.filter((event) => event.kind === "reply_text_delta").map((event) => "text" in event ? event.text : "").join("")).toBe("same example");
      for (const toolTransport of ["grammar", "native_tools"] as const) {
        const parsed = tryParseToolCalls({ content, reasoningContent: "", stop: true, truncated: false } as CompletionResult,
          profile, { toolTransport, toolCallAdapter: null }, [], false);
        expect(parsed.ok).toBe(true);
        if (parsed.ok) expect(parsed.batch.calls[0]).toMatchObject({ tool: "reply", args: { text: "same example" } });
      }
    },
  );
});
