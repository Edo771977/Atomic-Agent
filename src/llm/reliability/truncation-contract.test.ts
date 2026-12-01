import { describe, expect, it } from "vitest";
import { detectModelFailure } from "./detect-model-failure.js";
import type { CompletionResult } from "../provider/completion-types.js";

const completion = (content: string, extra: Partial<CompletionResult> = {}): CompletionResult => ({
  content, reasoningContent: "", stop: false, truncated: true,
  timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 256 },
  usage: { promptTokens: 10, completionTokens: 256, totalTokens: 266 },
  cacheHitTokens: 0, slotId: -1, modelId: "inert-fixture", ...extra,
});
const nativeCall = (name: string) => [{ id: "fixture", type: "function" as const,
  function: { name, arguments: '{"query":"unfinished' } }];
const cases = [
  { label: "explicit reasoning", result: completion("<think>Decide the next step"), part: "reasoning" },
  { label: "partial inert call", result: completion('[{"tool":"test.noop","args":{"query":"unfinished'), part: "tool_call", tool: "test.noop" },
  { label: "partial reply text", result: completion('[{"tool":"reply","args":{"text":"unfinished'), part: "text" },
  { label: "native inert call", result: completion("", { toolCalls: nativeCall("test.noop") }), part: "tool_call", tool: "test.noop" },
  { label: "plain answer", result: completion("An unfinished answer"), part: "text" },
  { label: "Qwen prefill", result: completion("Decide the next step"), reading: { openReasoning: true }, part: "reasoning" },
  { label: "Gemma prefill", result: completion("Decide the next step"), reading: { openReasoning: true, openTag: "<|channel>thought", closeTag: "<channel|>" }, part: "reasoning" },
  { label: "split reasoning channel", result: completion("An unfinished answer", { reasoningContent: "Decide the next step" }), reading: { openReasoning: true }, part: "text" },
  { label: "closed Qwen then call", result: completion('Decided.</think>[{"tool":"test.noop","args":{"query":"unfinished'), reading: { openReasoning: true }, part: "tool_call", tool: "test.noop" },
  { label: "reasoning channel only", result: completion("", { reasoningContent: "Decide the next step" }), part: "reasoning" },
  { label: "bounded cut tool name", result: completion(`[{"tool":"${"x".repeat(10_000)}","args":{"query":"unfinished`), part: "tool_call" },
  { label: "native reply text", result: completion("", { toolCalls: nativeCall("reply") }), part: "text" },
];


describe("W10.3a cut location preserves the cap contract", () => {
  it.each(cases)("$label", item => {
    const options = { requestedMaxTokens: 256, contextWindow: 1_000_000, ...(item.reading ? { cutReading: item.reading } : {}) };
    const result = detectModelFailure(item.result, options);
    expect(result).toMatchObject({ reason: "truncated", truncation: { cause: "reply_cap", part: item.part } });
    if (item.tool) expect(result?.truncation).toMatchObject({ cutTool: item.tool });
    else expect(result?.truncation).not.toHaveProperty("cutTool");
  });
});
