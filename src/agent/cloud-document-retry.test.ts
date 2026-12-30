import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { userTurn, assistantReplyTurn } from "../session/conversation-turn.js";
import { compactionBoundaryHash } from "../session/session-compaction.js";
import { SessionStore } from "../session/session-store.js";
import { expect, it, vi } from "vitest";
import { AgentLoop } from "./agent-loop.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { createEmptySessionState, type SessionState } from "../session/session-state.js";
import { cloudContextEntries } from "../session/cloud-context.js";
import { SlotManager } from "../llm/slot-manager.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { fakeAnswer } from "../llm/provider/fake-provider.fixture.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import { buildOpenAiChatBody } from "../llm/provider/openai/openai-build-body.js";
import { captureModelModePolicy } from "../llm/model-mode.js";
import { OpenAiHttpError } from "../llm/provider/openai/openai-http.js";
import { markCommittedContextOverflow } from "../llm/reliability/request-size-evidence.js";

const name = "os.fs.read_document";
const mode = { mode: "cloud", source: "provider", providerId: "cloud", modelId: "test" } as const;
const source = Array.from({ length: 2400 }, (_, i) => "第" + i + "段𠮷 大小不同 " + i ** 2 + "\n").join("");
type Scenario = "count" | "half" | "twice" | "cancel" | "reserve" | "committed" | "ordinary" | "fallback" | "smaller" | "history" | "plain" | "masked";

async function run(scenario: Scenario) {
  const tool = scenario === "plain" ? "os.fs.read" : name;
  const cuts: (number | undefined)[] = [];
  const workingDir = process.cwd();
  const sentinel = "document-retry-secret-sentinel";
  const knownSecrets = () => [{ label: "fixture", value: sentinel, exact: true }];
  const registry = new ToolRegistry({ knownSecrets });
  let exposed = false;
  const controller = new AbortController();
  const reads: unknown[] = [];
  const saved: SessionState[] = [];
  const batches: string[][] = [];
  const learned = vi.fn();
  const list = vi.fn(async () => ({ tool: "os.fs.list", status: "ok" as const, summary: "other", details: {}, truncated: false }));
  registry.register({ name: "os.fs.list", description: "list", readonly: true, run: list });
  registry.register({ name: tool, description: "read", readonly: true, async run(args) {
    reads.push(args);
    return { tool, status: "ok", summary: scenario === "masked" ? sentinel + source : source, details: { offset: 0, format: "plain" }, truncated: false };
  } });
  registry.register({ name: "reply", description: "reply", readonly: true, async run() {
    return { tool: "reply", status: "ok", summary: "done", details: {}, truncated: false };
  } });
  const errors: string[] = [];
  const deps: ConstructorParameters<typeof AgentLoop>[0] = {
    capabilities: { platform: process.platform, arch: process.arch, browserChannel: "chrome",
      workingDir, hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    toolDescriptors: DEFAULT_TOOL_DESCRIPTORS.filter(d => [tool, "reply", "os.fs.list"].includes(d.name)),
    skillCatalog: [], profile: PLAIN_INSTRUCT_PROFILE, toolTransport: "native_tools",
    registry, slotManager: new SlotManager(1), grammar: "", supportsSlotAffinity: false,
    contextWindow: () => 200_000, persistContext: state => saved.push(structuredClone(state)),
    onContextWindowObserved: learned,
    ...(scenario === "history" ? {
      priceCompletion: () => 1,
      compaction: {
        open() {}, close() {},
        beforeStep(input, options) {
          if (options.requested !== "overflow") return;
          cuts.push(options.cloudCutLimit);
          options.onSpend?.(0.25);
          return Promise.resolve({ ...input.session, compaction: {
            version: 1 as const, summary: "previous work", coveredThrough: 2,
            boundaryHash: compactionBoundaryHash(input.session.turns[1]!), reason: "overflow" as const,
            createdAt: Date.now(), tokensBefore: 100, tokensAfter: 10, model: null,
          } });
        },
      },
    } : {}),
    knownSecrets,
    onEvent(event) {
      if (scenario === "masked" && JSON.stringify(event).includes(sentinel)) exposed = true;
      if (event.type === "loop_failed") errors.push(event.error.message);
    },
    llmComplete: async params => {
      const fallback = scenario === "fallback" || scenario === "smaller";
      const window = fallback ? 160_000 : 200_000;
      const modelMode = fallback ? { ...mode, providerId: "backup" } : mode;
      const link = params.prepareForLink?.({ modelMode, contextWindow: window, transport: "native_tools" });
      const body = buildOpenAiChatBody({ ...params, ...link, modelMode: mode }, "model", false);
      const messages = body.messages as { role: string; content: string }[];
      const results = messages.filter(m => m.role === "tool").map(m => m.content);
      if (!results.length) return { ...fakeAnswer("cloud"), toolCalls: [
        { function: { name: "os__fs__list", arguments: '{"path":"."}' } },
        ...[0, 1, 2].map(i => ({ function: { name: tool.replaceAll(".", "__"),
          arguments: JSON.stringify({ path: "sub folder/" + i + ".txt" }) } })),
      ] };
      batches.push(results);
      if (batches.length === 1 || scenario === "twice") {
        const counts = scenario === "half" ? "" : scenario === "reserve"
          ? " (1000 in the messages, 210000 in the completion)" : " (225000 in the messages, 100 in the completion)";
        const limit = scenario === "smaller" ? 128_000 : window;
        const error = new OpenAiHttpError(`Maximum context length is ${limit} tokens.${counts}`, 400, "test");
        if (scenario === "committed") markCommittedContextOverflow(error);
        if (scenario === "ordinary") throw new Error("unrelated failure");
        throw error;
      }
      if (scenario === "cancel") {
        controller.abort();
        controller.signal.throwIfAborted();
      }
      return { ...fakeAnswer("cloud"), toolCalls: [{ function: { name: "reply", arguments: '{"text":"done"}' } }] };
    },
  };
  const loop = new AgentLoop(deps);
  const modelModePolicy = captureModelModePolicy({ activeTextProvider: "cloud", activeEmbeddingProvider: "cloud",
    toolTransport: "auto", providers: [{ id: "cloud", kind: "openrouter", modelMode: "cloud" }] });
  const initial = createEmptySessionState({ id: "test", workingDir });
  if (scenario === "history") initial.turns = [userTurn("previous"), assistantReplyTurn("prior work")];
  const result = await loop.runTurn(initial,
    { maxSteps: 4, signal: controller.signal, modelModePolicy, userMessage: "Read." });
  expect(reads).toHaveLength(3);
  expect(list).toHaveBeenCalledOnce();
  if (scenario === "masked") {
    expect(exposed).toBe(false);
    expect(JSON.stringify({ batches, saved, errors, result }).includes(sentinel)).toBe(false);
  }
  const resume = async (session: SessionState) => new AgentLoop(deps).runTurn(session,
    { maxSteps: 4, signal: controller.signal, modelModePolicy, userMessage: "Continue." });
  return { batches, result, saved, learned, errors, resume, reads, cuts };
}

it.each(["count", "half", "fallback", "smaller"] as const)("reprojects one mixed batch and preserves the original journal (%s)", async scenario => {
  const { batches, result, saved, learned } = await run(scenario);
  expect(result.reason).toBe("reply");
  // Compare with the refusing link's own 160k, even though the primary has 200k.
  if (scenario === "smaller") expect(learned.mock.calls).toEqual([[128_000, "backup"]]);
  else expect(learned).not.toHaveBeenCalled();
  expect(batches).toHaveLength(2);
  const [before, after] = batches;
  expect(after).toHaveLength(4);
  expect(after![0]).toBe("other");
  for (const [i, body] of after!.slice(1).entries()) {
    const hint = /\n… \[truncated\] (\{.*\}) \(truncated\)$/.exec(body)!;
    const prefix = body.slice(0, hint.index);
    expect(prefix.length).toBeGreaterThan(1000);
    expect(prefix.length).toBeLessThan(before![i + 1]!.length);
    expect(source.startsWith(prefix)).toBe(true);
    expect(JSON.parse(hint[1]!).args).toMatchObject({ offset: Array.from(prefix).length, path: "sub folder/" + i + ".txt" });
  }
  const rejected = saved.find(s => s.cloudContext?.entries.some(e => e.turn.kind === "tool_result"))!.cloudContext!;
  const resumed: SessionState = JSON.parse(JSON.stringify(saved.at(-1)));
  expect(resumed.cloudContext!.entries.slice(0, rejected.entries.length)).toEqual(rejected.entries);
  const view = cloudContextEntries(resumed.cloudContext!, 0);
  expect(view.flatMap(({ turn }) => turn.kind === "tool_result" ? [turn.body + (turn.truncated ? " (truncated)" : "")] : [])).toEqual(after);
  expect(view.flatMap(({ turn }) => turn.kind === "tool_result" ? [turn.callId] : []))
    .toEqual(view.flatMap(({ turn }) => turn.kind === "assistant_tool_call" ? [turn.callId] : []));
});
it("shares the retry with compaction, pins the batch and charges both completions and the summary", async () => {
  const { batches, result, cuts } = await run("history");
  expect(cuts).toEqual([3]);
  expect(result.reason).toBe("reply");
  expect(result.spendUsd).toBe(2.25);
  expect(batches).toHaveLength(2);
  expect(batches[1]![1]!.length).toBeLessThan(batches[0]![1]!.length);
});
it("reuses the masked extraction throughout recovery", async () => {
  const { batches } = await run("masked");
  expect(batches).toHaveLength(2);
  expect(batches[1]![1]!.startsWith("[redacted:fixture]")).toBe(true);
});
it("spends just one retry", async () => {
  const { batches, errors } = await run("twice");
  expect(batches).toHaveLength(2);
  expect(errors[0]).toMatch(/no longer fits/);
});
it("propagates cancellation on the retry", async () => {
  const { batches, result } = await run("cancel");
  expect(batches).toHaveLength(2);
  expect(result.reason).toBe("cancelled");
});
it.each(["committed", "ordinary", "reserve", "plain"] as const)("does not shrink for %s", async scenario => {
  const { batches } = await run(scenario);
  if (scenario === "reserve" || scenario === "plain") {
    // The existing native reply-cap recovery retries with the same results.
    expect(batches).toHaveLength(2);
    expect(batches[1]!.every((body, i) => body === batches[0]![i])).toBe(true);
  } else expect(batches).toHaveLength(1);
});

it.runIf(process.env.ATOMIC_AGENT_DOCUMENT_RESTART_HOST === "1")("reopens the corrected journal in a fresh loop", async () => {
  const { batches, saved, resume, reads } = await run("count");
  const dir = mkdtempSync(join(tmpdir(), "saved document "));
  const dbFile = join(dir, "session.sqlite");
  try {
    const writer = new SessionStore({ dbFile });
    try { writer.save(saved.at(-1)!); } finally { writer.close(); }
    const reader = new SessionStore({ dbFile });
    try {
      const session = reader.load("test")!;
      const next = await resume(session);
      expect(next.reason).toBe("reply");
      expect(batches).toHaveLength(3);
      expect(batches[2]).toEqual(batches[1]);
      expect(reads).toHaveLength(3);
    } finally { reader.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
