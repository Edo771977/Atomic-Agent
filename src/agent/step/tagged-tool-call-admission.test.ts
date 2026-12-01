import { describe, expect, it, vi } from "vitest";
import { executeStep } from "../step-executor.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE, type ModelProfile } from "../../llm/model-profile.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { CompletionResult, ToolCallTransport } from "../../llm/provider/completion-types.js";

const unknownBlock = "<tool_call>\n<function=unregistered.example>\n<parameter=query>example</parameter>\n</function>\n</tool_call>";
const quotedCall = 'For illustration only:\n<tool_call>\n[{"tool":"test.noop","args":{}}]\n</tool_call>';

function completion(content: string, extra: Partial<CompletionResult> = {}): CompletionResult {
  return { content, reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 5 },
    cacheHitTokens: 0, slotId: -1, modelId: "inert-fixture", ...extra };
}

async function run(content: string, transport: ToolCallTransport, grammarSkipped = false, extra: Partial<CompletionResult> = {}, profile: ModelProfile = PLAIN_INSTRUCT_PROFILE) {
  const registry = new ToolRegistry();
  for (const name of ["test.noop", "reply", "finish"]) registry.register({
    name, description: "inert fixture", readonly: true,
    run: async args => compressToolResult({ tool: name, status: "ok", output: String(args.text ?? args.summary ?? "fixture") }),
  });
  const dispatch = vi.spyOn(registry, "invoke");
  const provider = vi.fn(async () => completion(content, { ...extra, ...(grammarSkipped ? { grammarSkipped: true } : {}) }));
  const outcome = await executeStep({
    session: createEmptySessionState({ id: "tagged-admission", workingDir: "/fixture" }),
    toolDescriptors: [], skillCatalog: [], stepIndex: 0, signal: new AbortController().signal,
    capabilities: { platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture",
      hasClipboard: false, hasWmctrl: false, hasNotifications: false },
  }, { registry, slotManager: new SlotManager(1), profile,
    toolTransport: transport, toolCallAdapter: null, supportsSlotAffinity: false,
    grammar: 'root ::= "fixture"', llmComplete: provider });
  return { outcome, dispatch, provider };
}

describe("tagged call text stays outside dispatch", () => {
  for (const profile of [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE]) for (const skipped of [false, true]) {
    it.each([
      'For illustration only:\n<tool_call>\n[{"tool":"test.noop","args":{}}]\n</tool_call>',
      'For illustration only:\n```xml\n<tool_call>\n[{"tool":"test.noop","args":{}}]\n</tool_call>\n```',
    ])(`does not dispatch tagged reasoning-only salvage (${profile.id}, skipped=${skipped}): %s`, async reasoningContent => {
      const { outcome, dispatch } = await run("", "native_tools", skipped, { reasoningContent }, profile);
      expect(outcome.terminal).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
      expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
    });
    it(`retains main's clean reasoning-only array salvage (${profile.id}, skipped=${skipped})`, async () => {
      const { outcome, dispatch, provider } = await run("", "native_tools", skipped, { reasoningContent: '[{"tool":"test.noop","args":{}}]' }, profile);
      expect(outcome.terminal).toBe(skipped ? "turn" : null);
      expect(dispatch.mock.calls.map(([name]) => name)).toEqual([skipped ? "reply" : "test.noop"]);
      expect(provider).toHaveBeenCalledTimes(skipped ? 2 : 1);
      if (skipped) expect(outcome.toolCalls[0]?.args.text).toBe("The model produced a malformed tool call.");
    });
  }
  it("does not gate genuine native calls on a tagged example in the reasoning channel", async () => {
    const { dispatch, provider } = await run("", "native_tools", false, {
      reasoningContent: quotedCall,
      toolCalls: [{ id: "real-native", type: "function", function: { name: "test.noop", arguments: "{}" } }],
    });
    expect(dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
    expect(provider).toHaveBeenCalledTimes(1);
  });
  for (const profile of [PLAIN_INSTRUCT_PROFILE, QWEN_THINK_PROFILE]) {
    for (const transport of ["grammar", "native_tools"] as const) for (const skipped of [false, true]) {
      for (const width of [3, 4]) it(`preserves quoted valid call JSON (${profile.id}, ${transport}, skipped=${skipped}, fence=${width})`, async () => {
        const marker = "`".repeat(width);
        const answer = `Quoted format:\n${marker}xml\n<tool_call>\n[{"tool":"test.noop","args":{}}]\n</tool_call>\n${marker}`;
        const content = profile === QWEN_THINK_PROFILE && transport === "grammar" ? `Done thinking.</think>\n${answer}` : answer;
        const { outcome, dispatch, provider } = await run(content, transport, skipped, {}, profile);
        expect(outcome.terminal).toBe("turn");
        expect(dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
        expect(outcome.toolCalls[0]?.args.text).toBe(answer);
        expect(provider).toHaveBeenCalledTimes(1);
      });
    }
  }
  for (const transport of ["grammar", "native_tools"] as const) for (const skipped of [false, true]) {
    it(`does not display a tagged quote from open reasoning (${transport}, skipped=${skipped})`, async () => {
      const content = `${transport === "native_tools" ? "<think>\n" : ""}Plan:\n\`\`\`xml\n<tool_call>\n[{"tool":"test.noop","args":{}}]\n</tool_call>\n\`\`\``;
      const { outcome, dispatch } = await run(content, transport, skipped, {}, QWEN_THINK_PROFILE);
      expect(outcome.terminal).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
      expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
    });
    it(`keeps a complete final array after a quote in open reasoning (${transport}, skipped=${skipped})`, async () => {
      const content = `${transport === "native_tools" ? "<think>\n" : ""}Plan:\n\`\`\`xml\n${unknownBlock}\n\`\`\`\n[{"tool":"test.noop","args":{}}]`;
      const { outcome, dispatch, provider } = await run(content, transport, skipped, {}, QWEN_THINK_PROFILE);
      expect(outcome.terminal).toBeNull();
      expect(dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
      expect(provider).toHaveBeenCalledTimes(1);
    });
  }
  for (const transport of ["grammar", "native_tools"] as const) for (const skipped of [false, true]) {
    for (const closed of [false, true]) it(`holds raw tags before Qwen reasoning extraction (${transport}, skipped=${skipped}, closed=${closed})`, async () => {
      const content = `${transport === "native_tools" ? "<think>\n" : ""}Plan:\n<tool_call>\n[{"tool":"test.noop","args":{}}]${closed ? "\n</tool_call>" : ""}`;
      const { outcome, dispatch } = await run(content, transport, skipped, {}, QWEN_THINK_PROFILE);
      expect(outcome.terminal).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
      expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
    });
    it(`ignores a tagged example wholly inside explicitly closed Qwen reasoning (${transport}, skipped=${skipped})`, async () => {
      const content = `<think>\n${unknownBlock}\n</think>\n[{"tool":"reply","args":{"text":"Answer."}}]`;
      const { outcome, dispatch } = await run(content, transport, skipped, {}, QWEN_THINK_PROFILE);
      expect(outcome.terminal).toBe("turn");
      expect(dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      expect(outcome.toolCalls[0]?.args.text).toBe("Answer.");
    });
  }
  for (const transport of ["grammar", "native_tools"] as const) {
    it.each([
      `\`\`\`\`xml\n${unknownBlock}\n\`\`\``,
      `~~~xml\n${unknownBlock}\n\`\`\``,
      "<tool_call>\n<function=unregistered.example>\n<parameter=query>cut",
    ])(`holds an unclosed or mismatched tagged example (${transport}): %s`, async text => {
      const { outcome, dispatch } = await run(text, transport, transport === "grammar");
      expect(outcome.terminal).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
      expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
    });
    it(`holds an unparsed tagged block (${transport})`, async () => {
      const { outcome, dispatch, provider } = await run(unknownBlock, transport, transport === "grammar");
      expect(outcome.terminal).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
      expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
      expect(provider.mock.calls.length).toBeLessThanOrEqual(2);
    });
    it(`does not execute JSON salvaged from a tagged prose example (${transport})`, async () => {
      const { outcome, dispatch, provider } = await run(quotedCall, transport);
      expect(outcome.terminal).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
      expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
      expect(provider.mock.calls.length).toBeLessThanOrEqual(2);
    });
    it(`preserves a closed four-backtick example with a shorter fence inside (${transport})`, async () => {
      const text = `Quoted format:\n\`\`\`\`xml\n\`\`\`\n${unknownBlock}\n\`\`\`\``;
      const { outcome, dispatch, provider } = await run(text, transport, transport === "grammar");
      expect(outcome.terminal).toBe("turn");
      expect(dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
      expect(outcome.toolCalls[0]?.args.text).toBe(text);
      expect(provider).toHaveBeenCalledTimes(1);
    });
  }
  it("runs only the genuine native call once and describes the unparsed tagged text honestly", async () => {
    const { outcome, dispatch, provider } = await run(unknownBlock, "native_tools", false, {
      toolCalls: [{ id: "real-native", type: "function", function: { name: "test.noop", arguments: "{}" } }],
    });
    expect(outcome.terminal).toBeNull();
    expect(dispatch.mock.calls.map(([name]) => name)).toEqual(["test.noop"]);
    expect(outcome.toolResults).toHaveLength(1);
    expect(outcome.toolResults[0]?.status).toBe("ok");
    expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
    expect(outcome.trimmedBatchNotice).not.toContain("Nothing ran");
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it("does not treat malformed native metadata as proof for a call salvaged from tagged prose", async () => {
    const { outcome, dispatch } = await run(quotedCall, "native_tools", true, {
      toolCalls: [{ id: "malformed-native", type: "function", function: { name: "test.noop", arguments: "not-json" } }],
    });
    expect(outcome.terminal).toBeNull();
    expect(dispatch).not.toHaveBeenCalled();
    expect(outcome.trimmedBatchNotice).toContain("<tool_call>");
  });
  it("does not hold a native answer whose tagged example is confined to reasoning", async () => {
    const { outcome, dispatch, provider } = await run("A plain answer.", "native_tools", false, { reasoningContent: unknownBlock });
    expect(outcome.terminal).toBe("turn");
    expect(dispatch.mock.calls.map(([name]) => name)).toEqual(["reply"]);
    expect(outcome.toolCalls[0]?.args.text).toBe("A plain answer.");
    expect(provider).toHaveBeenCalledTimes(1);
  });
});
