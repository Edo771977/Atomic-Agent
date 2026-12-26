import { describe, expect, it } from "vitest";
import { prepareStepInference } from "./step/step-inference.js";
import { executeStep } from "./step-executor.js";
import { createEmptySessionState } from "../session/session-state.js";
import { userTurn } from "../session/conversation-turn.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { SlotManager } from "../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { fakeAnswer } from "../llm/provider/fake-provider.fixture.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import { buildPrompt } from "../prompt/build-prompt.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";
import { captureModelModePolicy } from "../llm/model-mode.js";

const mode = { mode: "cloud", source: "provider", providerId: "cloud", modelId: "test" } as const;
const html = "Questo lungo testo ha piu parole".repeat(12288);
const name = "os.fs.read_document";

async function deliver(window: number | null, texts: string[], history = "", serving = window) {
  const registry = new ToolRegistry();
  registry.register({ name, description: "fixture", readonly: true, async run(args) {
    return { tool: name, status: "ok", summary: texts[Number(args.path)]!,
      truncated: false, details: { format: "html", offset: 0 } };
  } });
  const session = createEmptySessionState({ id: "document", workingDir: "/work" });
  session.turns = [userTurn("read " + history)];
  const ctx = { session, stepIndex: 0, signal: new AbortController().signal,
    toolDescriptors: DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [],
    capabilities: { platform: process.platform, arch: process.arch, browserChannel: "chrome" as const,
      workingDir: "/work", hasClipboard: false, hasWmctrl: false, hasNotifications: false } };
  const modelModePolicy = captureModelModePolicy({ activeTextProvider: "cloud", activeEmbeddingProvider: "cloud",
    toolTransport: "auto", providers: [{ id: "cloud", kind: "openrouter", modelMode: "cloud" }] });
  const { nextSession } = await executeStep(ctx, { registry, modelMode: mode, modelModePolicy, slotManager: new SlotManager(1),
    grammar: "", profile: PLAIN_INSTRUCT_PROFILE, toolTransport: "native_tools", toolCallAdapter: null,
    supportsSlotAffinity: false, contextWindow: window, profileWindowApplies: false,
    llmComplete: async params => {
      params.prepareForLink?.({ modelMode: mode, contextWindow: serving, transport: "native_tools" });
      return { ...fakeAnswer("cloud"), toolCalls: texts.map((_, i) => ({
        function: { name: "os__fs__read_document", arguments: JSON.stringify({ path: String(i) }) },
      })) };
    } });
  if (window === 200000 && texts.length === 1) {
    const prepared = prepareStepInference({ ...ctx, session: nextSession, stepIndex: 1 }, {
      registry, modelMode: mode, modelModePolicy, slotManager: new SlotManager(1),
      grammar: "", profile: PLAIN_INSTRUCT_PROFILE, toolTransport: "native_tools", toolCallAdapter: null,
      supportsSlotAffinity: false, contextWindow: window, profileWindowApplies: false,
      llmComplete: async () => fakeAnswer("cloud"),
    });
    const retry = prepared.llmParams.prepareForLink!({ modelMode: mode, contextWindow: 128000, transport: "native_tools" });
    expect(retry.prompt).toContain("larger window");
    expect(retry.prompt.includes(html)).toBe(false);
    const again = prepared.llmParams.prepareForLink!({ modelMode: mode, contextWindow: window, transport: "native_tools" });
    expect(again.prompt === prepared.prompt.text).toBe(true);
    expect(prepared.prompt.text.includes(html)).toBe(true);
  }
  const input = { ...ctx, session: nextSession, modelMode: mode, toolTransport: "native_tools" as const,
    suppressReasoningPrefill: true, contextWindow: serving };
  const prompt = buildPrompt(input);
  const messages = buildOpenAiChatBody({ prompt: prompt.text, messages: prompt.messages, modelMode: mode,
    contextBudget: prompt.contextBudget, tools: [{ type: "function", function: { name: "read" } }] },
  "model", false).messages as { role: string; content: string }[];
  const later = buildPrompt({ ...input, session: { ...nextSession, cloudContext: prompt.cloudContext,
    turns: [...nextSession.turns, userTurn("continue")] } });
  expect(later.cloudContext!.entries.slice(0, prompt.cloudContext!.entries.length)).toEqual(prompt.cloudContext!.entries);
  return messages.filter(m => m.role === "tool").map(m => m.content);
}

describe("cloud document commitment", () => {
  it("preserves fitting and unknown windows", async () => {
    expect(await deliver(200000, [html])).toEqual([html]);
    expect(await deliver(null, [html.repeat(4)])).toEqual([html.repeat(4)]);
  });

  it("splits only oversized batches, including a smaller serving link and a crowded history", async () => {
    for (const [window, serving, history, count] of [
      [128000, 128000, "", 3], [1000000, 128000, "", 1], [128000, 128000, "a".repeat(220000), 1],
    ] as const) {
      const shown = await deliver(window, Array<string>(count).fill(html), history, serving);
      expect(shown).toHaveLength(count);
      for (const [index, body] of shown.entries()) {
        const match = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(body);
        expect(match !== null).toBe(true);
        const { args } = JSON.parse(match![1]!);
        expect(args.path).toBe(String(index));
        expect(args.offset).toBeGreaterThan(0);
        expect(body.slice(0, match!.index)).toBe(html.slice(0, args.offset));
      }
    }
  });
});
