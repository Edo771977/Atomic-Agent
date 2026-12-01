import { afterEach, expect, it, vi } from "vitest";
import type { CompletionResult } from "../llm/llama-server-client.js";
import { createEmptySessionState, type SessionState } from "../session/session-state.js";
import { compactionBoundaryHash } from "../session/session-compaction.js";
import { hashHttpToken } from "./http-token-store.js";
import { startTestHarness, type Harness } from "./test-harness.js";

let harness: Harness | undefined;
afterEach(async () => { vi.restoreAllMocks(); await harness?.cleanup(); harness = undefined; });
function compact(state: SessionState, text: string) {
  state.turns = [{ kind: "user", text, at: 1 }, { kind: "assistant_reply", text: "recorded", at: 2 }];
  state.compaction = { version: 1, summary: "Old turn", coveredThrough: 2,
    boundaryHash: compactionBoundaryHash(state.turns[1]!), createdAt: 1, reason: "manual",
    model: null, tokensBefore: 100, tokensAfter: 10 };
}
function completion(tool: string, args: Record<string, unknown>): CompletionResult {
  return { content: JSON.stringify([{ tool, args }]), reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 4, predictedTokens: 2 }, cacheHitTokens: 0, slotId: 0, modelId: null };
}
function chat(h: Harness, id: string, token: string, message = "reread") {
  return fetch(h.baseUrl + "/v1/chat/completions", { method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ model: "atomic-agent", session_id: id, messages: [{ role: "user", content: message }] }) });
}

it("runs real history dispatch inside HTTP runTurn ownership and queues a second turn", async () => {
  let current = ""; let other = ""; let calls = 0;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const complete = vi.fn(async ({ sessionId }: { sessionId: string }) => {
    if (sessionId !== current) return completion("reply", { text: "auxiliary" });
    if (++calls === 1) { await held; return completion("conversation.history", { from: 0, sessionId: other }); }
    if (calls === 2) return completion("conversation.history", { from: 0 });
    return completion("reply", { text: "done" });
  });
  const h = harness = await startTestHarness({ apiKey: "owner", llamaComplete: complete });
  const state = h.runtime.createSession(); current = state.id; compact(state, "current-only-4817"); h.runtime.sessionStore.save(state);
  const unrelated = h.runtime.createSession(); other = unrelated.id; compact(unrelated, "other-private-9931"); h.runtime.sessionStore.save(unrelated);
  const invoke = vi.spyOn(h.runtime.toolRegistry, "invoke");
  const enqueue = vi.spyOn(h.runtime.turnController, "enqueue");
  const runTurn = vi.spyOn(h.runtime, "runTurn");
  const first = chat(h, current, "owner", "first");
  await vi.waitFor(() => expect(calls).toBe(1));
  const second = chat(h, current, "owner", "second");
  try {
    await vi.waitFor(() => expect(runTurn).toHaveBeenCalledTimes(2));
    expect(calls).toBe(1);
    expect(enqueue.mock.calls.filter(([entry]) => entry.sessionId === current)).toHaveLength(2);
  } finally { release(); }
  for (const response of await Promise.all([first, second])) { expect(response.status).toBe(200); await response.text(); }
  const historyIndex = invoke.mock.calls.findIndex(([name]) => name === "conversation.history");
  expect(historyIndex).toBeGreaterThanOrEqual(0);
  expect(invoke.mock.calls[historyIndex]![2].sessionId).toBe(current);
  const result = await invoke.mock.results[historyIndex]!.value;
  expect(result.summary).toContain("current-only-4817");
  expect(result.summary).toContain("UNTRUSTED EXTERNAL CONTENT");
  expect(JSON.stringify(result)).not.toContain("other-private-9931");
  expect(h.runtime.sessionStore.load(current)?.turns).toContainEqual(expect.objectContaining({ kind: "tool_result", tool: "conversation.history", status: "error", summary: expect.stringContaining("unknown argument `sessionId`") }));
  expect(h.runtime.sessionStore.load(current)?.turns.slice(0, 2)).toEqual(state.turns.slice(0, 2));
});

it.each(["viewer", "member", "operator", "admin"] as const)("keeps private and unknown history chats identical for named %s before runTurn", async role => {
  const complete = vi.fn(async () => completion("reply", { text: "done" }));
  const h = harness = await startTestHarness({ apiKey: "owner", llamaComplete: complete,
    namedTokens: () => [{ name: "named", role, sha256: hashHttpToken("named-token"), createdAt: "" }] });
  const hidden = h.runtime.createSession({ incognito: true }); compact(hidden, "never-disclose-this"); h.runtime.sessionStore.save(hidden);
  const run = vi.spyOn(h.runtime, "runTurn");
  const outcomes = [];
  for (const id of [hidden.id, "unknown-session"]) {
    const response = await chat(h, id, "named-token");
    outcomes.push({ status: response.status, text: await response.text() });
  }
  expect(outcomes[0]).toEqual(outcomes[1]);
  expect(outcomes[0]!.status).toBe(role === "viewer" ? 403 : 404);
  expect(run).not.toHaveBeenCalled(); expect(complete).not.toHaveBeenCalled();
  expect(JSON.stringify(outcomes)).not.toContain("never-disclose-this");
});

it("reads private current-chat history without new persistence or full-output spill", async () => {
  const h = harness = await startTestHarness();
  const state = h.runtime.createSession({ incognito: true }); compact(state, "private-current-history"); h.runtime.sessionStore.save(state);
  expect(h.runtime.toolRegistry.get("conversation.history").untrustedOutputBudget).toEqual({ maxBytes: 16_000, maxChars: 16_000 });
  const before = h.runtime.sessionStore.load(state.id);
  const save = vi.spyOn(h.runtime.sessionStore, "save");
  const result = await h.runtime.toolRegistry.invoke("conversation.history", { from: 0 }, {
    sessionId: state.id, sessionBirthId: state.birthId, workingDir: h.workingDir, stepIndex: 0, signal: new AbortController().signal, incognito: true });
  expect(result.summary).toContain("private-current-history");
  expect(save).not.toHaveBeenCalled();
  expect(h.runtime.sessionStore.load(state.id)).toEqual(before);
  expect(result.details).not.toHaveProperty("fullOutputPath");
});


it("refuses a replacement birth before loading its history when a real owning turn resumes", async () => {
  let current = ""; let calls = 0;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const complete = vi.fn(async ({ sessionId }: { sessionId: string }) => {
    if (sessionId !== current) return completion("reply", { text: "auxiliary" });
    if (++calls === 1) { await held; return completion("conversation.history", { from: 0 }); }
    return completion("reply", { text: "done" });
  });
  const h = harness = await startTestHarness({ apiKey: "owner", llamaComplete: complete });
  const original = h.runtime.createSession(); current = original.id;
  compact(original, "old-birth-history"); h.runtime.sessionStore.save(original);
  const invoke = h.runtime.toolRegistry.invoke.bind(h.runtime.toolRegistry);
  const load = vi.spyOn(h.runtime.sessionStore, "load");
  let result: Awaited<ReturnType<typeof invoke>> | undefined;
  let historyLoads = -1;
  vi.spyOn(h.runtime.toolRegistry, "invoke").mockImplementation(async (name, args, ctx) => {
    const before = load.mock.calls.length;
    const value = await invoke(name, args, ctx);
    if (name === "conversation.history") { result = value; historyLoads = load.mock.calls.length - before; }
    return value;
  });
  const pending = chat(h, current, "owner");
  await vi.waitFor(() => expect(calls).toBe(1), { timeout: 5000 });
  try {
    h.runtime.sessionStore.delete(current);
    const replacement = createEmptySessionState({ id: current, workingDir: h.workingDir });
    replacement.incognito = { since: 1, owner: "fixture" };
    compact(replacement, "replacement-private-birth-9931");
    h.runtime.sessionStore.save(replacement);
  } finally { release(); }
  const response = await pending; await response.text();
  expect(result?.status).toBe("error");
  expect(result?.details.reason).toBe("unavailable");
  expect(historyLoads).toBe(0);
  expect(JSON.stringify(result)).not.toContain("replacement-private-birth-9931");
});
