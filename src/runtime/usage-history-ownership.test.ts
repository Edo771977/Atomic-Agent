import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { getConfig, resetConfigCache } from "../config/index.js";
import { UsageHistoryStore } from "../session/usage-history.js";
import { usageProjectRef, usageSessionKey } from "../session/usage-project-key.js";
import { SessionUsageLedger } from "../session/usage-meter.js";
import { SessionStore } from "../session/session-store.js";
import { createEmptySessionState } from "../session/session-state.js";
import type { CompletionResult } from "../llm/llama-server-client.js";
import type { CompletionRequest } from "../llm/provider/completion-types.js";
import type { LlmProvider } from "../llm/provider/index.js";
import { DEFAULT_FALLBACK_TIMING, ProviderFallbackChain } from "../llm/fallback/index.js";
import { DeferredLocalBackendProbes } from "../llm/local-backend-gate.js";
import { TurnUsageMeter } from "../analytics/index.js";
import { createUsageHistoryPrivacy } from "./usage-history-privacy.js";
import { connectRuntimeFallback } from "./composition/runtime-inference.js";
import { askSideQuestion } from "./side-question.js";
import { createIncognitoSessions } from "./incognito-sessions.js";
import { installRuntimeSessionDelete } from "./composition/runtime-session-services.js";
import { createHttpServer } from "../http/http-server.js";
import { createSideQuestionHandler } from "../http/route-side-question.js";
import { createDeleteSessionHandler } from "../http/route-sessions.js";
import type { AgentRuntime } from "./runtime-contract.js";

const stores: SessionStore[] = [];
afterEach(() => { for (const store of stores.splice(0)) store.close(); vi.unstubAllEnvs(); resetConfigCache(); });
const reply = (): CompletionResult => ({ content: "synthetic answer", reasoningContent: "", stop: true, truncated: false,
  timing: { promptMs: 1, predictedMs: 1, promptTokens: 10, predictedTokens: 5 },
  cacheHitTokens: 0, slotId: -1, modelId: "model", usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, costUsd: 0.3 } });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "usage-owner-"));
  vi.stubEnv("ATOMIC_AGENT_STATE_DIR", dir); resetConfigCache();
  const config = getConfig();
  config.llm = { ...config.llm!, activeTextProvider: "served", providers: [{ id: "served", kind: "openai-compatible", baseUrl: "http://127.0.0.1:19001/v1", defaultChatModel: "model" }] };
  const store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") }); stores.push(store);
  installRuntimeSessionDelete(store, () => {}, { endSession: () => [] });
  const privateChats = createIncognitoSessions({ sessionStore: store, tracesDir: null, isBusy: () => false, logger: { warn() {} } });
  const save = (id: string, incognito = false) => {
    const state = createEmptySessionState({ id, workingDir: dir, ...(incognito ? { incognito: store.newIncognitoMark() } : {}) });
    expect(store.save(state)).toBe(true);
    if (incognito) privateChats.noteTurn(state);
    return state;
  };
  const ledger = new SessionUsageLedger();
  const policy = { ledger, activePrivate: privateChats.hasOpenMark,
    snapshot: (id: string) => store.getSessionUsageIdentity(id) };
  const capture = createUsageHistoryPrivacy(policy);
  const history = new UsageHistoryStore({ path: join(dir, "usage-history.json"),
    workingDirOf: id => store.loadPolicySubject(id)?.workingDir });
  const provider = { id: "served", kind: "openai-compatible" as const, chatModelId: "model", complete: vi.fn(async (_request: CompletionRequest) => reply()),
    completeStream: vi.fn(async function* (_request: CompletionRequest) { return reply(); }) };
  const wired = connectRuntimeFallback({}, { fallbackChain: new ProviderFallbackChain({ resolve: () => ({ chain: ["served"], timing: DEFAULT_FALLBACK_TIMING }) }),
    resolveActiveLlmSlice: () => ({ provider: provider as unknown as LlmProvider, transport: "native_tools", isLlamaServer: false,
      adapter: null, slotAffinity: false, parallelTools: false, strictTools: false }),
    localBackend: new DeferredLocalBackendProbes({ isActive: () => false, restore: async () => {} }, false),
    profileManager: undefined, costAccumulator: undefined, turnUsageMeter: new TurnUsageMeter(), resolveModelPricing: () => undefined,
    usageHistory: history, sessionUsage: ledger, captureUsageHistory: capture });
  const ask = (sessionId?: string, signal?: AbortSignal) => askSideQuestion("synthetic question", {
    sessionId, signal, toolTransport: "native_tools", slotId: () => -1, complete: params => wired.llmComplete(params),
  });
  return { store, privateChats, save, history, provider, wired, ask, ledger };
}
const rows = (history: UsageHistoryStore) => Object.values(history.read().days).flat();

it("captures the real side-question owner's project before inference, without using the auxiliary alias", async () => {
  const f = fixture(); const original = f.save("ordinary");
  f.save("btw:ordinary");
  f.provider.complete.mockImplementation(async () => {
    original.workingDir = "/changed-after-admission"; f.store.save(original);
    return reply();
  });
  const expected = usageProjectRef(f.store.loadPolicySubject("ordinary")?.workingDir);
  await f.ask("ordinary");
  const file = f.history.read();
  expect(Object.values(file.projects ?? {}).flat()).toMatchObject([{ project: expected.key, label: expected.label, calls: 1 }]);
  expect(Object.values(file.sessions ?? {}).flat()).toEqual([usageSessionKey("ordinary")]);
});

it("counts a foreground side question for its known ordinary source without an alias", async () => {
  const f = fixture(); f.save("ordinary");
  expect((await f.ask("ordinary")).ok).toBe(true);
  expect(rows(f.history)[0]).toMatchObject({ calls: 1, usd: 0.3 });
  expect(f.provider.complete.mock.calls[0]?.[0]).not.toHaveProperty("usageHistoryOwnerSessionId");
});
it("an ordinary auxiliary alias cannot authorize usage from an incognito source", async () => {
  const f = fixture(); f.save("private", true); f.save("btw:private");
  expect((await f.ask("private")).ok).toBe(true);
  expect(rows(f.history)).toEqual([]);
});
it("a draft cannot borrow the identity of a stored ordinary btw:draft chat", async () => {
  const f = fixture(); f.save("btw:draft");
  expect((await f.ask()).ok).toBe(true);
  expect(rows(f.history)).toEqual([]);
});
it("an unowned routing partition cannot authorize persistence even if its ID names an ordinary chat", async () => {
  const f = fixture(); f.save("enhance:private");
  await f.wired.llmComplete({ sessionId: "enhance:private", prompt: "synthetic", grammar: "", slotId: -1 });
  expect(rows(f.history)).toEqual([]);
});
it("does not resolve the ledger twice and borrow an ordinary grandparent for a private direct owner", async () => {
  const f = fixture(); f.save("direct-owner", true); f.save("other-owner");
  f.ledger.forward("worker", "direct-owner"); f.ledger.forward("direct-owner", "other-owner");
  await f.wired.llmComplete({ sessionId: "worker", usageHistoryOwnerSessionId: "worker", prompt: "synthetic", grammar: "", slotId: -1 });
  expect(rows(f.history)).toEqual([]);
});
it.each([false, true])("revalidates the original owner birth at completion (stream=%s)", async streaming => {
  const f = fixture(); const original = f.save("owner");
  let release!: () => void;
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const pending = new Promise<void>(resolve => { release = resolve; });
  f.provider.complete.mockImplementation(async () => { entered(); await pending; return reply(); });
  f.provider.completeStream.mockImplementation(async function* () { entered(); await pending; return reply(); });
  const params = { sessionId: "routing", budgetOwnerSessionId: "owner", prompt: "synthetic", grammar: "", slotId: -1 };
  const answer = streaming ? (async () => { const stream = f.wired.llmCompleteStream!(params); while (!(await stream.next()).done) { /* drain */ } })() : f.wired.llmComplete(params);
  await started;
  f.store.delete("owner"); const replacement = f.save("owner");
  expect(replacement.birthId).not.toBe(original.birthId);
  release(); await answer;
  expect(rows(f.history)).toEqual([]);
});
it("HTTP alias cleanup and ordinary recreation cannot publish the private source's pending reply", async () => {
  const f = fixture(); f.save("private-http", true); const oldAlias = f.save("btw:private-http", true);
  let release!: () => void;
  let entered!: () => void;
  let signal: AbortSignal | undefined;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const pending = new Promise<void>(resolve => { release = resolve; });
  f.provider.complete.mockImplementation(async request => { signal = request.signal; entered(); await pending; return reply(); });
  const runtime = { sessionStore: f.store, discardIncognitoSession: (id: string) => f.privateChats.discard(id),
    askSideQuestion: (_q: string, options: { sessionId?: string; signal?: AbortSignal }) => f.ask(options.sessionId, options.signal) } as unknown as AgentRuntime;
  const key = "SyntheticUsageOwnerReviewCredential";
  const server = await createHttpServer({ runtime, host: "127.0.0.1", port: 0, apiKey: key, routes: [
    { method: "POST", path: "/api/btw", handler: createSideQuestionHandler() },
    { method: "DELETE", path: "/api/sessions/{id}", handler: createDeleteSessionHandler() },
  ] });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const answer = fetch(`${base}/api/btw`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ question: "synthetic", session_id: "private-http" }) });
    await started;
    const deleted = await fetch(`${base}/api/sessions/btw%3Aprivate-http`, { method: "DELETE", headers: { authorization: `Bearer ${key}` } });
    expect(deleted.status).toBe(200); await deleted.arrayBuffer();
    const replacement = f.save("btw:private-http"); expect(replacement.birthId).not.toBe(oldAlias.birthId);
    expect(signal?.aborted).toBe(false); release();
    const response = await answer; expect(response.status).toBe(200); await response.arrayBuffer();
    expect(rows(f.history)).toEqual([]);
  } finally { release?.(); await server.close(); }
});
