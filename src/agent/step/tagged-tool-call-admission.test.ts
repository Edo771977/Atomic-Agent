import { describe, expect, it, vi } from "vitest";
import { executeStep } from "../step-executor.js";
import { ToolRegistry } from "../../tools/tool-registry.js";
import { compressToolResult } from "../../compressor/result-compressor.js";
import { SlotManager } from "../../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../llm/model-profile.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { CompletionResult, ToolCallTransport } from "../../llm/provider/completion-types.js";

const unknownBlock = "<tool_call>\n<function=unregistered.example>\n<parameter=query>example</parameter>\n</function>\n</tool_call>";
const quotedCall = 'For illustration only:\n<tool_call>\n[{"tool":"test.noop","args":{}}]\n</tool_call>';

function completion(content: string, extra: Partial<CompletionResult> = {}): CompletionResult {
  return { content, reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 5 },
    cacheHitTokens: 0, slotId: -1, modelId: "inert-fixture", ...extra };
}

async function run(content: string, transport: ToolCallTransport, grammarSkipped = false) {
  const registry = new ToolRegistry();
  for (const name of ["test.noop", "reply", "finish"]) registry.register({
    name, description: "inert fixture", readonly: true,
    run: async args => compressToolResult({ tool: name, status: "ok", output: String(args.text ?? args.summary ?? "fixture") }),
  });
  const dispatch = vi.spyOn(registry, "invoke");
  const provider = vi.fn(async () => completion(content, grammarSkipped ? { grammarSkipped: true } : {}));
  const outcome = await executeStep({
    session: createEmptySessionState({ id: "tagged-admission", workingDir: "/fixture" }),
    toolDescriptors: [], skillCatalog: [], stepIndex: 0, signal: new AbortController().signal,
    capabilities: { platform: "darwin", arch: "arm64", browserChannel: "chrome", workingDir: "/fixture",
      hasClipboard: false, hasWmctrl: false, hasNotifications: false },
  }, { registry, slotManager: new SlotManager(1), profile: PLAIN_INSTRUCT_PROFILE,
    toolTransport: transport, toolCallAdapter: null, supportsSlotAffinity: false,
    grammar: 'root ::= "fixture"', llmComplete: provider });
  return { outcome, dispatch, provider };
}

describe("tagged call text stays outside dispatch", () => {
  for (const transport of ["grammar", "native_tools"] as const) {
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
});
