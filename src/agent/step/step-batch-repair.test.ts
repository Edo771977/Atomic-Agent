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
import { tryParseToolCalls } from "./step-parsing.js";
import { GrammarError } from "../../llm/reliability/llm-failures.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import type { StepBatchPolicy } from "./step-batch-policy.js";
import { finishStepBatchRepair } from "./step-batch-parsing.js";
import type { StepContext, StepDependencies } from "./step-contract.js";
import type { PreparedStepInference } from "./step-inference.js";
import type { ParseDeps } from "./step-parsing.js";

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
function repair(content: string, extra: Partial<CompletionResult> = {}) {
  const log = () => {};
  const ctx = { session: { id: "s-1" }, stepIndex: 1, toolDescriptors: [] } as unknown as StepContext;
  const deps = {
    llmComplete: vi.fn(() => { throw new Error("unexpected inference during repair parsing"); }),
    profile: PLAIN_INSTRUCT_PROFILE,
    toolTransport: "grammar",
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
  const retryParseDeps = { toolTransport: "grammar", toolCallAdapter: null } as unknown as ParseDeps;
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
    const err = thrown(() => repair('{"tool":"os.fs.read","args":{"path":"example.txt"}}', { grammarSkipped }));
    expect(err).toBeInstanceOf(GrammarError);
    expect((err as GrammarError).path).toBe("repair_failed");
  });

  it.each([true, undefined] as const)("accepts a complete production array in repair (grammarSkipped=%s)", (grammarSkipped) => {
    expect(repair('[{"tool":"os.fs.read","args":{"path":"example.txt"}}]', { grammarSkipped }).batch.calls)
      .toEqual([{ tool: "os.fs.read", args: { path: "example.txt" } }]);
  });

  it("accepts the foreign tool_calls array only when the grammar was skipped", () => {
    const body = '{"tool_calls":[{"name":"os.fs.read","arguments":{"path":"example.txt"}}]}';
    expect(repair(body, { grammarSkipped: true }).batch.calls)
      .toEqual([{ tool: "os.fs.read", args: { path: "example.txt" } }]);
    expect(thrown(() => repair(body))).toBeInstanceOf(GrammarError);
  });

  it.each([
    'Example: [{"tool":"os.fs.read","args":{"path":"example.txt"}}] Do not run it.',
    'Example: {"tool":"os.fs.read","args":{"path":"example.txt"}} Do not run it.',
    'Example: ```json\n[{"tool":"os.fs.read","args":{"path":"example.txt"}}]\n```',
  ])("never dispatches a call embedded in prose: %s", (answer) => {
    try {
      const parsed = repair(answer, { grammarSkipped: true });
      expect(parsed.batch.calls.every((call) => call.tool === "reply")).toBe(true);
    } catch (error) {
      expect(error).toBeInstanceOf(GrammarError);
    }
  });

  it("reads prose that opens with [ as the reply, like the first parse does", () => {
    // Before ATO-2422 this body ended the step: `replyFallbackBatch`
    // refuses any body that opens with `[` or `{`.
    const answer = "[1] The docs say {x} is a set.";
    const parsed = repair(answer, { grammarSkipped: true });
    expect(parsed.batch.calls).toEqual([{ tool: "reply", args: { text: answer } }]);
  });

  it("still fails a call-looking repair body, tagged as repair_failed without the grammar", () => {
    const err = thrown(() => repair('[{"tool": "os.fs.read", "args": ', { grammarSkipped: true }));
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
