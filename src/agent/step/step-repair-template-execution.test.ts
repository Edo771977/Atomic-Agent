import { describe, expect, it, vi } from "vitest";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../llm/model-profile.js";
import type { CompletionResult } from "../../llm/provider/completion-types.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { executeStep } from "../step-executor.js";
import type { LlmStreamParams, StepContext, StepDependencies } from "./step-contract.js";

const call = '[{"tool":"test.noop","args":{}}]';
const neutral = "The model produced a malformed tool call.";

function completion(content: string, grammarSkipped = false): CompletionResult {
  return { content, reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 1, predictedTokens: 1 },
    cacheHitTokens: 0, slotId: -1, modelId: "inert-repair", ...(grammarSkipped ? { grammarSkipped: true as const } : {}) };
}

function fixture(repairedText: string) {
  const registry = new ToolRegistry();
  const noop = vi.fn(async () => compressToolResult({ tool: "test.noop", status: "ok", output: "inert" }));
  registry.register({ name: "test.noop", description: "inert fixture", readonly: true, run: noop });
  registry.register({ name: "reply", description: "inert terminal", readonly: true,
    run: async args => compressToolResult({ tool: "reply", status: "ok", output: String(args.text) }) });
  const dispatch = vi.spyOn(registry, "invoke");
  const requests: LlmStreamParams[] = [];
  const controller = new AbortController();
  const provider = vi.fn(async (params: LlmStreamParams) => {
    requests.push(params);
    if (requests.length > 2) throw new Error("a step must not request a third completion");
    if (requests.length === 1) return completion("malformed");
    // Simulate the server-template path: it renders chat.user, not prompt.
    return params.chat?.user.includes("### tool-call-repair")
      ? completion(repairedText, true) : completion("malformed");
  });
  const ctx: StepContext = {
    session: createEmptySessionState({ id: "repair-template-step", workingDir: "/fixture" }),
    toolDescriptors: [{ name: "test.noop", summary: "inert fixture", argsSchema: "{}" }],
    capabilities: { platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture",
      hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    skillCatalog: [], stepIndex: 0, signal: controller.signal, maxTokens: 2048,
  };
  const deps: StepDependencies = { registry, profile: PLAIN_INSTRUCT_PROFILE, toolTransport: "grammar",
    toolCallAdapter: null, grammar: 'root ::= "fixture"', slotManager: new SlotManager(1),
    supportsSlotAffinity: false, llmComplete: provider };
  return { run: () => executeStep(ctx, deps), noop, dispatch, requests, controller };
}

describe("server-template repair through executeStep", () => {
  it.each([
    { body: "I cannot make that call.", expected: "I cannot make that call." },
    { body: `An example only: ${call} Do not execute it.`, expected: neutral },
  ])("delivers an exact reply without work dispatch: $body", async ({ body, expected }) => {
    const f = fixture(body);
    const result = await f.run();
    expect(result.terminal).toBe("turn");
    expect(result.toolCalls).toEqual([{ tool: "reply", args: { text: expected } }]);
    expect(f.requests).toHaveLength(2);
    expect(f.noop).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
    expect(f.requests[1]!.chat!.system).toBe(f.requests[0]!.chat!.system);
    expect(f.requests[1]!.chat!.prefixHash).toBe(f.requests[0]!.chat!.prefixHash);
    expect(f.requests[1]!.signal).toBe(f.controller.signal);
    expect(f.requests[1]!.maxTokens).toBe(1024);
  });

  it("runs only the complete call the repaired completion supplied, never the notice", async () => {
    const f = fixture(call);
    const result = await f.run();
    expect(result.terminal).toBeNull();
    expect(result.toolCalls).toEqual([{ tool: "test.noop", args: {} }]);
    expect(f.requests).toHaveLength(2);
    expect(f.noop).toHaveBeenCalledOnce();
    expect(f.dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
  });
});
