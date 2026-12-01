import { describe, expect, it, vi } from "vitest";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { ModelError } from "../../llm/index.js";
import { PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE } from "../../llm/model-profile.js";
import type { CompletionResult, ToolCallTransport } from "../../llm/provider/completion-types.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { executeStep } from "../step-executor.js";
import type { StepContext, StepDependencies } from "./step-contract.js";

const completion = (content: string, extra: Partial<CompletionResult> = {}): CompletionResult => ({
  content, reasoningContent: "", stop: false, truncated: true,
  timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 256 },
  usage: { promptTokens: 10, completionTokens: 256, totalTokens: 266 },
  cacheHitTokens: 0, slotId: -1, modelId: "inert-cut", ...extra,
});

describe("W10.3a cut detection precedes dispatch through executeStep", () => {
  it.each([
    { label: "grammar call", transport: "grammar", qwen: false, part: "tool_call" },
    { label: "native call", transport: "native_tools", qwen: false, part: "tool_call" },
    { label: "prefilled reasoning", transport: "grammar", qwen: true, part: "reasoning" },
  ] as const)("$label in initial and repair requests", async ({ transport, qwen, part }) => {
    for (const repair of [false, true]) {
      const registry = new ToolRegistry();
      const noop = vi.fn(async () => compressToolResult({ tool: "test.noop", status: "ok", output: "inert" }));
      registry.register({ name: "test.noop", description: "inert fixture", readonly: true, run: noop });
      const dispatch = vi.spyOn(registry, "invoke");
      const cut = completion(qwen ? "Decide the next step" : '[{"tool":"test.noop","args":{"query":"unfinished', {
        ...(transport === "native_tools" ? { content: "", toolCalls: [{ id: "fixture", type: "function" as const,
          function: { name: "test.noop", arguments: '{"query":"unfinished' } }] } : {}),
      });
      const responses = repair
        ? [completion(qwen ? "Decided.</think>malformed" : "malformed", { stop: true, truncated: false,
          ...(transport === "native_tools" ? { content: "", toolCalls: [{ id: "bad-fixture", type: "function" as const,
            function: { name: "test.noop", arguments: "{not json" } }] } : {}),
        }), cut]
        : [cut];
      const provider = vi.fn(async () => {
        const next = responses.shift();
        if (!next) throw new Error("unexpected completion after cut");
        return next;
      });
      const ctx: StepContext = {
        session: createEmptySessionState({ id: "cut-step", workingDir: "/fixture" }),
        toolDescriptors: [{ name: "test.noop", summary: "inert fixture", argsSchema: "{query:string}" }],
        capabilities: { platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture",
          hasClipboard: false, hasWmctrl: false, hasNotifications: false },
        skillCatalog: [], stepIndex: 0, signal: new AbortController().signal, maxTokens: 256,
      };
      const deps: StepDependencies = { registry, profile: qwen ? QWEN_THINK_PROFILE : PLAIN_INSTRUCT_PROFILE,
        toolTransport: transport as ToolCallTransport, toolCallAdapter: null, grammar: 'root ::= "fixture"',
        slotManager: new SlotManager(1), supportsSlotAffinity: false, llmComplete: provider };
      const error = await executeStep(ctx, deps).then(() => null, (failure: unknown) => failure);
      expect(error).toBeInstanceOf(ModelError);
      expect(error).toMatchObject({ reason: "truncated", stage: repair ? "repair" : "initial", transport,
        truncation: { part, ...(qwen ? {} : { cutTool: "test.noop" }) } });
      expect(provider).toHaveBeenCalledTimes(repair ? 2 : 1);
      expect(dispatch).not.toHaveBeenCalled();
      expect(noop).not.toHaveBeenCalled();
    }
  });
});
