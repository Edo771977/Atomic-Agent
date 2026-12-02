import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { UsageHistoryStore } from "../session/usage-history.js";
import { SessionUsageLedger } from "../session/usage-meter.js";
import { SessionStore } from "../session/session-store.js";
import { createEmptySessionState } from "../session/session-state.js";
import { createUsageHistoryPrivacy } from "./usage-history-privacy.js";
import { createUsageToolObserver } from "./usage-tool-observer.js";
import { ToolRegistry } from "../tools/tool-registry.js";
import { compressToolResult } from "../compressor/result-compressor.js";
import { executeStep } from "../agent/step-executor.js";
import { buildGrammar } from "../llm/grammar/build-grammar.js";
import { PLAIN_INSTRUCT_PROFILE } from "../llm/model-profile.js";
import { SlotManager } from "../llm/slot-manager.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import type { StepEvent } from "../agent/step-events.js";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const f of cleanups.splice(0).reverse()) f(); });
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "usage-tool-")); cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const sessions = new SessionStore({ dbFile: join(dir, "sessions.sqlite") }); cleanups.push(() => sessions.close());
  const save = (id: string, privateChat = false) => {
    const state = createEmptySessionState({ id, workingDir: "/private/project", ...(privateChat ? { incognito: sessions.newIncognitoMark() } : {}) });
    sessions.save(state); return state;
  };
  save("owner"); save("private", true); const ledger = new SessionUsageLedger(); ledger.forward("worker", "owner");
  const path = join(dir, "usage-history.json");
  const store = new UsageHistoryStore({ path, workingDirOf: id => sessions.loadPolicySubject(id)?.workingDir });
  const capture = createUsageHistoryPrivacy({ ledger, snapshot: id => sessions.getSessionUsageIdentity(id), activePrivate: () => false });
  const observe = createUsageToolObserver({ store, capture, isKnownTool: name => name === "os.fs.read" });
  const parsed = (id: string, name = "os.fs.read", index = 0) => observe(id, { type: "llm_event", event: {
    type: "tool_call_parsed", call: { tool: name, args: { path: "/private/argument-secret" } }, batchIndex: index, batchSize: index + 1,
  } });
  const finished = (id: string, name = "os.fs.read", index = 0) => observe(id, { type: "llm_event", event: {
    type: "tool_call_executed", result: compressToolResult({ tool: name, status: "ok", output: "private result" }),
    batchIndex: index, batchSize: index + 1, durationMs: 1,
  } });
  const start = (id: string) => observe(id, { type: "step_started", stepIndex: 0 });
  return { dir, path, sessions, store, observe, save, parsed, finished, start, ledger };
}

it("keeps admission private and revalidates the true owner's birth, ignoring unknown, terminal, orphan and duplicate results", () => {
  const f = fixture();
  for (const id of ["private", "unknown", "fusion/owner:forged"]) { f.start(id); f.parsed(id); f.finished(id); }
  f.start("owner"); f.finished("owner");
  f.parsed("owner", "reply"); f.finished("owner", "reply");
  f.parsed("owner", "unknown", 1); f.finished("owner", "unknown", 1);
  expect(existsSync(f.path)).toBe(false);
  f.start("private"); f.parsed("private"); f.sessions.delete("private"); f.save("private"); f.finished("private");
  f.start("owner"); f.parsed("owner"); f.sessions.delete("owner"); f.save("owner"); f.finished("owner");
  expect(existsSync(f.path)).toBe(false);
  f.start("worker"); f.parsed("worker"); f.finished("worker"); f.finished("worker");
  expect(Object.values(f.store.read().tools ?? {}).flatMap(Object.values)).toEqual([{ calls: 1, errors: 0 }]);
  expect(readFileSync(f.path, "utf8")).not.toMatch(/private|owner|worker|argument|result/);
  f.observe("worker", { type: "loop_completed", reason: "max_steps" }); f.finished("worker");
  expect(Object.values(f.store.read().tools ?? {}).flatMap(Object.values)).toEqual([{ calls: 1, errors: 0 }]);
});

it("uses the privacy gate's one resolved owner, without borrowing authority from a second ledger edge", () => {
  const f = fixture(); f.save("direct-owner", true);
  f.ledger.forward("worker", "direct-owner"); f.ledger.forward("direct-owner", "owner");
  f.start("worker"); f.parsed("worker"); f.finished("worker");
  expect(existsSync(f.path)).toBe(false);
});

it("observes a real executeStep/ToolRegistry invocation once and isolates reporting faults", async () => {
  const f = fixture(); const registry = new ToolRegistry(); const run = vi.fn(async () =>
    compressToolResult({ tool: "os.fs.read", status: "error", output: "synthetic failure" }));
  registry.register({ name: "os.fs.read", description: "inert fixture", readonly: true, run });
  const grammar = await buildGrammar(PLAIN_INSTRUCT_PROFILE, join(process.cwd(), "grammars"));
  const session = f.save("real-step"); const events: StepEvent[] = [];
  f.start(session.id);
  await executeStep({ session, toolDescriptors: DEFAULT_TOOL_DESCRIPTORS,
    capabilities: { platform: "win32", arch: "x64", workingDir: f.dir, browserChannel: "chrome", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    skillCatalog: [], stepIndex: 0, signal: new AbortController().signal, userMessage: "read the synthetic fixture" },
  { registry, grammar, profile: PLAIN_INSTRUCT_PROFILE, slotManager: new SlotManager(2),
    toolTransport: "grammar", toolCallAdapter: null, supportsSlotAffinity: true,
    llmComplete: async () => ({ content: JSON.stringify([{ tool: "os.fs.read", args: { path: "/private/argument-secret" } }]),
      reasoningContent: "", stop: true, truncated: false, timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 5 }, cacheHitTokens: 0, slotId: 0, modelId: "fixture" }),
    onEvent: event => { events.push(event); f.observe(session.id, { type: "llm_event", event }); } });
  expect(run).toHaveBeenCalledOnce();
  expect(Object.values(f.store.read().tools ?? {}).flatMap(Object.values)).toEqual([{ calls: 1, errors: 1 }]);
  for (const event of events.filter(e => e.type === "tool_call_executed")) f.observe(session.id, { type: "llm_event", event });
  expect(Object.values(f.store.read().tools ?? {}).flatMap(Object.values)).toEqual([{ calls: 1, errors: 1 }]);
  expect(readFileSync(f.path, "utf8")).not.toContain("argument-secret");
});
