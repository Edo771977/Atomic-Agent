import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentLoop } from "./agent-loop.js";
import { buildOsFsReadDocumentTool } from "../tools/os/read-document/read-document.js";
import { compressToolResult } from "../compressor/result-compressor.js";
import { createContextCompaction } from "../runtime/context-compaction.js";
import { TurnController } from "../runtime/turn-controller.js";
import { SessionStore } from "../session/session-store.js";
import { getConfig } from "../config/index.js";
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

it.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")(
  "reassembles two oversized sheets from one cloud batch across compactions", async () => {
    const workingDir = await mkdtemp(join(tmpdir(), "cloud sheets "));
    const store = new SessionStore({ dbFile: ":memory:" });
    try {
      const Excel = (await import("exceljs")).default;
      const book = new Excel.Workbook();
      const path = "book.xlsx";
      const secret = "document-boundary-private-value";
      const sheets = ["Entrate", "Uscite"].map(name => {
        const sheet = book.addWorksheet(name);
        const rows = Array.from({ length: 600 }, (_, i) =>
          name + i + " " + ("parola " + secret + " ").repeat(24) + "end");
        for (const row of rows) sheet.addRow([row]);
        const text = "## Sheet: " + name + "\n\n" + rows.join("\n");
        return { name, expected: text.replaceAll(secret, "[redacted:fixture]"), joined: "", parts: 0 };
      });
      await book.xlsx.writeFile(join(workingDir, path));
      const registry = new ToolRegistry({ knownSecrets: () => [{ label: "fixture", value: secret, exact: true }] });
      registry.register(buildOsFsReadDocumentTool());
      registry.register({ name: "reply", description: "reply", readonly: true,
        async run() { return compressToolResult({ tool: "reply", status: "ok", output: "done" }); } });
      const common = {
        capabilities: { platform: process.platform, arch: process.arch, browserChannel: "chrome" as const,
          workingDir, hasClipboard: false, hasWmctrl: false, hasNotifications: false },
        toolDescriptors: DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [], profile: PLAIN_INSTRUCT_PROFILE,
        toolTransport: "native_tools" as const,
      };
      const window = 128000;
      let compacted = 0;
      const compaction = createContextCompaction({
        config: () => getConfig().agent.compaction, sessionStore: store, turnController: new TurnController(),
        complete: async () => fakeAnswer("cloud", "Reading two sheets. Continue from the visible offsets."),
        route: () => ({ providerId: "cloud", transport: "native_tools", serverTemplate: true }),
        sideCallSlotId: () => 2, persist: state => store.save(state),
        emit: event => { if (event.type === "compaction_completed") compacted++; },
        promptInput: session => ({ ...common, session, contextWindow: window }),
      });
      let pending = sheets.map(sheet => ({ sheet, args: { path, sheets: [sheet.name], offset: 0 } }));
      let first = true;
      const failures: string[] = [];
      const loop = new AgentLoop({
        onEvent: event => { if (event.type === "loop_failed") failures.push(event.error.message); },
        ...common, registry, slotManager: new SlotManager(1), grammar: "", supportsSlotAffinity: false,
        contextWindow: () => window, persistContext: state => store.save(state), compaction: compaction.control,
        llmComplete: async params => {
          const link = params.prepareForLink?.({ modelMode: mode, contextWindow: window, transport: "native_tools" });
          const body = buildOpenAiChatBody({ ...params, ...link, modelMode: mode }, "model", false);
          const messages = body.messages as { role: string; content: string }[];
          if (!first && pending.length) {
            const results = messages.filter(m => m.role === "tool").slice(-pending.length);
            expect(results).toHaveLength(pending.length);
            pending = pending.flatMap(({ sheet }, i) => {
              const content = results[i]!.content;
              expect(content).not.toMatch(/unverified|restart|document-boundary|private-value/i);
              const hint = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(content);
              const part = hint ? content.slice(0, hint.index) : content;
              expect(sheet.expected.startsWith(part, sheet.joined.length)).toBe(true);
              expect(part).not.toMatch(/\[redacted:[^\]]*$/);
              sheet.joined += part;
              sheet.parts++;
              if (!hint) return [];
              const call = JSON.parse(hint[1]!);
              expect(call).toMatchObject({ tool: name, args: { path, sheets: [sheet.name], offset: sheet.joined.length } });
              return [{ sheet, args: call.args }];
            });
          }
          first = false;
          const toolCalls = pending.length ? pending.map(({ args }) => ({
            function: { name: "os__fs__read_document", arguments: JSON.stringify(args) },
          })) : [{ function: { name: "reply", arguments: '{"text":"done"}' } }];
          return { ...fakeAnswer("cloud"), toolCalls };
        },
      });
      const modelModePolicy = captureModelModePolicy({ activeTextProvider: "cloud", activeEmbeddingProvider: "cloud",
        toolTransport: "auto", providers: [{ id: "cloud", kind: "openrouter", modelMode: "cloud" }] });
      const result = await loop.runTurn(createEmptySessionState({ id: "sheets", workingDir }),
        { userMessage: "Read both sheets.", maxSteps: 30, signal: new AbortController().signal, modelModePolicy });
      expect(failures).toEqual([]);
      expect(result.reason).toBe("reply");
      expect(compacted).toBeGreaterThan(0);
      for (const sheet of sheets) {
        expect(sheet.parts).toBeGreaterThan(1);
        expect(sheet.joined === sheet.expected).toBe(true);
      }
      store.save(result.session);
      const next = await loop.runTurn(store.load("sheets")!,
        { userMessage: "Answer OK.", maxSteps: 30, signal: new AbortController().signal, modelModePolicy });
      expect(next.reason).toBe("reply");
      expect(failures).toEqual([]);
    } finally {
      store.close();
      await rm(workingDir, { recursive: true, force: true });
    }
  }, 30_000);
