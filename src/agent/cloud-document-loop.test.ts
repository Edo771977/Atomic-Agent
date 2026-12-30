import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentLoop } from "./agent-loop.js";
import { buildOsFsReadDocumentTool } from "../tools/os/read-document/read-document.js";
import { compressToolResult, fullToolResult } from "../compressor/result-compressor.js";
import { createContextCompaction } from "../runtime/context-compaction.js";
import { TurnController } from "../runtime/turn-controller.js";
import { SessionStore } from "../session/session-store.js";
import { getConfig } from "../config/index.js";
import { expect, it } from "vitest";
import { createEmptySessionState } from "../session/session-state.js";
import { userTurn, assistantReplyTurn } from "../session/conversation-turn.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { SlotManager } from "../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { fakeAnswer } from "../llm/provider/fake-provider.fixture.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";
import { captureModelModePolicy } from "../llm/model-mode.js";
import { OpenAiHttpError } from "../llm/provider/openai/openai-http.js";

const mode = { mode: "cloud", source: "provider", providerId: "cloud", modelId: "test" } as const;
const name = "os.fs.read_document";
const htmlNotice = "\n… [truncated] The original document continues. This reader cannot extract more text.";

const rows = {
  prose: (i: number) => `Paragrafo ${i}. Questa è una riga di testo normale, con parole comuni e accenti perché è un documento italiano.`,
  short: (i: number) => `Voce ${i}\n12,50`,
  csv: (i: number) => `"${i}","Mario Rossi","Via Roma 12","Milano","2026-01-01","1250.00"`,
  json: (i: number) => `    {"id": ${i}, "nome": "Mario", "citta": "Milano", "importo": 12.5},`,
  quotes: (i: number) => `«Sì», disse, "va bene" e poi "andiamo" al numero ${i} della strada principale.`,
  markdown: (i: number) => `| ${i} | "Milano" | C:\\dati\\export | 12,50 |`,
  chinese: (i: number) => `第${i}行，今天天气很好，我们一起去公园散步。`,
  japanese: (i: number) => `第${i}行。今日は晴れているので、公園を散歩します。`,
  escapes: (i: number) => `${i}\t"\\\\\\\t"\\\t`,
};

interface Scenario {
  window: number;
  kind: keyof typeof rows;
  batch?: number;
  otherTool?: boolean;
  mutate?: boolean;
  history?: "full" | "pinned" | "escaped";
  auto?: boolean;
  html?: boolean;
  strict?: boolean;
  small?: boolean;
  diagnostics?: { locale: "zh-tw" | "ja" | "it"; tokensPerChar: number };
  actualWindow?: number;
}

async function readThroughLoop(test: Scenario) {
  const { kind, batch = 1 } = test;
  let window = test.window;
  const learned: number[] = [];
  const workingDir = await mkdtemp(join(tmpdir(), "cloud documents "));
  const store = new SessionStore({ dbFile: ":memory:" });
  try {
    const registry = new ToolRegistry();
    registry.register(buildOsFsReadDocumentTool());
    const other = "voce ".repeat(30_000).trimEnd();
    registry.register({ name: "os.fs.list", description: "list", readonly: true, async run() {
      return compressToolResult({ tool: "os.fs.list", status: "ok", output: other },
        { maxSummaryLength: 200_000, maxTailLines: Infinity });
    } });
    registry.register({ name: "reply", description: "reply", readonly: true, async run() {
      return compressToolResult({ tool: "reply", status: "ok", output: "done" });
    } });
    const signal = new AbortController().signal;
    const size = test.small ? 320_000 : window === 128_000 ? 600_000 : 1_000_000;
    let text = "";
    if (test.diagnostics) {
      const path = join("node_modules", "typescript", "lib", test.diagnostics.locale, "diagnosticMessages.generated.json");
      const lines = Object.values<string>(JSON.parse(await readFile(path, "utf8")));
      // Keep prose distinct from the full set, which also includes code and placeholders.
      const sample = (test.diagnostics.locale === "zh-tw"
        ? lines.filter(line => (line.match(/\p{Ideographic}/gu)?.length ?? 0) >= 0.7 * line.length)
        : lines).join("\n") + "\n";
      expect(sample.length).toBeGreaterThan(10_000);
      text = sample.repeat(Math.ceil(size / sample.length)).slice(0, size);
    } else {
      for (let i = 0; text.length < size; i++) text += rows[kind](i) + "\n";
    }
    const files = await Promise.all(Array.from({ length: batch }, async (_, i) => {
      const path = `a ${i}.${test.html ? "html" : "txt"}`;
      const source = test.html ? `<p>${text}</p>` : test.diagnostics ? text : i + " " + text;
      await writeFile(join(workingDir, path), source);
      const result = await registry.invoke(name, { path }, { workingDir, sessionId: "reference", stepIndex: 0,
        signal, modelMode: "cloud" });
      expect(result.status).toBe("ok");
      let expected = test.diagnostics ? source : fullToolResult(result).summary;
      if (test.html) {
        expect(expected.slice(-htmlNotice.length)).toBe(htmlNotice);
        expected = expected.slice(0, -htmlNotice.length);
      }
      expect(expected.length).toBeGreaterThan(300_000);
      return { path, source, expected, joined: "", sizes: [] as number[] };
    }));
    const common = {
      capabilities: { platform: process.platform, arch: process.arch, browserChannel: "chrome" as const,
        workingDir, hasClipboard: false, hasWmctrl: false, hasNotifications: false },
      // With the full catalog, a one-token-per-character provider can reject
      // the initial 128k request before the document tool is even called.
      toolDescriptors: test.strict ? DEFAULT_TOOL_DESCRIPTORS.filter(d => d.name === name || d.name === "reply")
        : DEFAULT_TOOL_DESCRIPTORS, skillCatalog: [], profile: PLAIN_INSTRUCT_PROFILE,
      toolTransport: "native_tools" as const,
    };
    let compacted = 0;
    const compaction = createContextCompaction({
      config: () => ({ ...getConfig().agent.compaction, ...(test.auto === false ? { auto: false } : {}) }),
      sessionStore: store, turnController: new TurnController(), complete: async () => fakeAnswer("cloud", "riassunto"),
      route: () => ({ providerId: "cloud", transport: "native_tools", serverTemplate: true }),
      sideCallSlotId: () => 2, persist: state => store.save(state),
      emit: event => { if (event.type === "compaction_completed") compacted++; },
      promptInput: session => ({ ...common, session, contextWindow: window }),
    });
    const start = () => files.map(file => ({ file, args: { path: file.path } as Record<string, unknown> }));
    let pending = start();
    let first = true;
    let restarts = 0;
    const failures: string[] = [];
    const warnings: string[] = [];
    const refusals: number[] = [];
    const loop = new AgentLoop({
      onEvent: event => { if (event.type === "loop_failed") failures.push(event.error.message); },
      ...common, registry, slotManager: new SlotManager(1), grammar: "", supportsSlotAffinity: false,
      contextWindow: () => window, persistContext: state => store.save(state), compaction: compaction.control,
      onContextWindowObserved: value => { learned.push(value); window = value; },
      llmComplete: async params => {
        const link = params.prepareForLink?.({ modelMode: mode, contextWindow: window, transport: "native_tools" });
        const body = buildOpenAiChatBody({ ...params, ...link, modelMode: mode }, "model", false);
        const messages = body.messages as { role: string; content: string }[];
        const tools = messages.filter(message => message.role === "tool");
        if (test.strict || test.diagnostics) {
          // Offline measurements, independent of the estimator under test.
          // About 38,400 tokens for the full scaffold, 29,000 in compact mode at 64k.
          const fixed = window === 64_000 ? 29_000 : 38_400;
          const tokens = test.diagnostics
            ? fixed + 16_384 + Math.ceil(test.diagnostics.tokensPerChar * tools.reduce((n, t) => n + t.content.length, 0))
            : Array.from(JSON.stringify(body)).length;
          const limit = test.actualWindow ?? window;
          if (tokens > limit) {
            refusals.push(tokens);
            throw new OpenAiHttpError(`This model's maximum context length is ${limit} tokens. However, you requested ${tokens} tokens.`, 400, "test");
          }
          if (test.diagnostics && !test.actualWindow) expect(tokens).toBeLessThanOrEqual(window * 0.97);
        }
        if (!first && pending.length) {
          const results = tools.slice(-pending.length);
          expect(results).toHaveLength(pending.length);
          if (test.otherTool && !files[0]!.sizes.length) expect(tools.some(t => t.content === other)).toBe(true);
          pending = pending.flatMap(({ file }, i) => {
            const content = results[i]!.content;
            if (content.includes("changed. Restart")) {
              restarts++;
              file.joined = "";
              return [{ file, args: { path: file.path } }];
            }
            if (content.startsWith("Document cannot fit")) {
              warnings.push(content);
              return [];
            }
            const hint = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(content);
            let part = hint ? content.slice(0, hint.index) : content;
            if (test.html && !hint) {
              const trailer = htmlNotice + " (truncated)";
              expect(content.slice(-trailer.length)).toBe(trailer);
              part = content.slice(0, -trailer.length);
            }
            file.sizes.push(part.length);
            file.joined += part;
            if (!hint) return [];
            const call = JSON.parse(hint[1]!);
            expect(call).toMatchObject({ tool: name, args: { path: file.path, offset: file.joined.length } });
            return [{ file, args: call.args }];
          });
          const file = files[0]!;
          if (test.mutate && !restarts && file.sizes.length === 2) {
            await writeFile(join(workingDir, file.path), file.source.replace("riga", "RIGA"));
            file.expected = file.expected.replace("riga", "RIGA");
          }
        }
        const toolCalls = pending.length ? pending.map(({ args }) => ({
          function: { name: "os__fs__read_document", arguments: JSON.stringify(args) },
        })) : [{ function: { name: "reply", arguments: '{"text":"done"}' } }];
        if (first && test.otherTool) toolCalls.unshift({ function: { name: "os__fs__list", arguments: '{"path":"."}' } });
        first = false;
        return { ...fakeAnswer("cloud"), toolCalls };
      },
    });
    const modelModePolicy = captureModelModePolicy({ activeTextProvider: "cloud", activeEmbeddingProvider: "cloud",
      toolTransport: "auto", providers: [{ id: "cloud", kind: "openrouter", modelMode: "cloud" }] });
    const state = createEmptySessionState({ id: "s", workingDir });
    if (test.history === "full") state.turns = [userTurn("previous"), assistantReplyTurn("x".repeat(205_000))];
    if (test.history === "escaped") state.turns = [userTurn("previous"), assistantReplyTurn("x".repeat(18_000))];
    const options = { maxSteps: 60, signal, modelModePolicy };
    // The pinned request survives even a successful checkpoint. Quotes
    // leave room in the flat estimate but not in the native JSON body.
    const userMessage = test.history === "pinned" ? "x".repeat(220_000)
      : test.history === "escaped" ? '"'.repeat(100_000) : "Read.";
    if (test.actualWindow) {
      const file = files[0]!;
      for (let turn = 0; turn < 2; turn++) {
        first = true;
        pending = start();
        file.joined = "";
        file.sizes = [];
        refusals.length = 0;
        const result = await loop.runTurn(turn ? store.load("s")! : state, { ...options, userMessage });
        store.save(result.session);
        expect(learned).toEqual([test.actualWindow]);
        expect(refusals).toHaveLength(turn && kind === "prose" ? 0 : 1);
        expect(failures).toEqual([]);
        expect(warnings).toEqual([]);
        expect(result.reason).toBe("reply");
        expect(file.joined === file.source, file.sizes.join(",")).toBe(true);
        // Applying the original shrink again to the 90k budget takes 13 parts.
        if (test.actualWindow === 90_000) expect(file.sizes.length).toBeLessThanOrEqual(8);
      }
      return;
    }
    const result = await loop.runTurn(state, { ...options, userMessage });
    if (test.strict) {
      expect(first).toBe(false);
      expect(refusals).toHaveLength(1);
      expect(result.reason).toBe("reply");
      expect(failures).toEqual([]);
      expect(warnings).toEqual([]);
      for (const file of files) expect(file.joined === file.expected).toBe(true);
      return;
    }
    expect(refusals).toEqual([]);
    expect(failures).toEqual([]);
    expect(result.reason).toBe("reply");
    expect(restarts).toBe(test.mutate ? 1 : 0);
    if (test.auto === false || test.history === "pinned" || test.history === "escaped") {
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(test.auto === false ? /disabled.*compact/i : /larger window/i);
      expect(compacted).toBe(test.history === "escaped" ? 1 : 0);
      expect(files[0]!.sizes).toHaveLength(test.auto === false ? 1 : 0);
    } else {
      expect(warnings).toEqual([]);
      expect(compacted).toBeGreaterThan(0);
      for (const file of files) {
        expect(file.joined === file.expected, file.sizes.join(",")).toBe(true);
        expect(file.sizes.length).toBeGreaterThan(1);
        for (const length of file.sizes.slice(0, -1)) expect(length).toBeGreaterThan(30_000 / batch);
        // The higher Han/kana prices and full 20% headroom require more parts
        // for the two dense fixtures. Keep the original bounds for all others.
        const denseLimits = window === 128_000 ? { chinese: 8, japanese: 7 } : { chinese: 7, japanese: 6 };
        const limit = test.diagnostics ? 10 : kind === "chinese" || kind === "japanese" ? denseLimits[kind] : 5;
        expect(file.sizes.length).toBeLessThanOrEqual(limit * batch + (test.mutate ? 2 : 0) + (kind === "escapes" ? 2 : 0));
      }
    }
    store.save(result.session);
    const next = await loop.runTurn(store.load("s")!, { ...options, userMessage: "Answer OK." });
    expect(next.reason).toBe("reply");
    expect(failures).toEqual([]);
  } finally {
    store.close();
    await rm(workingDir, { recursive: true, force: true });
  }
}

it.each([
  { window: 128_000, actualWindow: 90_000, kind: "prose", locale: "it", tokensPerChar: 0.273 },
  { window: 128_000, actualWindow: 64_000, kind: "prose", locale: "it", tokensPerChar: 0.273 },
  { window: 200_000, actualWindow: 128_000, kind: "chinese", locale: "zh-tw", tokensPerChar: 1.281 },
] as const)("learns the smaller window and rereads $locale at $actualWindow", async test => {
  await readThroughLoop({ ...test, diagnostics: test });
}, 60_000);

for (const window of [128_000, 200_000]) {
  it.each([
    { kind: "chinese", locale: "zh-tw", tokensPerChar: 0.914 },
    { kind: "japanese", locale: "ja", tokensPerChar: 0.585 },
  ] as const)("reads varied $locale diagnostics without refusals at " + window, async diagnostics => {
    await readThroughLoop({ window, kind: diagnostics.kind, diagnostics });
  }, 60_000);

  it.each(Object.keys(rows) as (keyof typeof rows)[])("reassembles %s at " + window, async kind => {
    await readThroughLoop({ window, kind });
  }, 60_000);

  it.each(["chinese", "japanese"] as const)("bounds a one-token-per-character refusal for %s at " + window, async kind => {
    await readThroughLoop({ window, kind, strict: true });
    await readThroughLoop({ window, kind, strict: true, small: true });
  }, 60_000);
}

it.each([
  { batch: 3 }, { otherTool: true }, { mutate: true }, { history: "full" }, { history: "pinned" },
  { history: "escaped" }, { auto: false },
] as const)("handles %j", async options => {
  await readThroughLoop({ window: 128_000, kind: "prose", ...options });
}, 60_000);

it.runIf(process.env.ATOMIC_AGENT_WEB_WORKER_TEST === "1")("reassembles extracted HTML", async () => {
  await readThroughLoop({ window: 128_000, kind: "prose", html: true });
}, 60_000);
