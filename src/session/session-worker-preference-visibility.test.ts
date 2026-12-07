import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database as DatabaseCtor } from "../native/load-better-sqlite3.js";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState } from "./session-state.js";
import { createFusionWorkerSession } from "./fusion-worker-session.js";
import { withSessionFusionWorker } from "./session-fusion-team.js";
import { classifySessionForSearch } from "./session-search.js";

let dir: string, store: SessionStore;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "preferred-worker-visibility-")); store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") }); });
afterEach(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });

const preference = withSessionFusionWorker({}, { ref: "openai:fixture", providerId: "openai", model: "fixture" }, 1);
const worker = createFusionWorkerSession({ workingDir: "/fixture", meta: { parentSessionId: "parent", taskId: "task" } });
describe("worker identity in public session lists and search", () => {
  it.each([
    { label: "operator preference", id: "operator", metadata: preference, visible: true },
    { label: "invalid empty stamp", id: "empty", metadata: { fusionWorker: {} }, visible: true },
    { label: "invalid scalar stamp", id: "scalar", metadata: { fusionWorker: 42 }, visible: true },
    { label: "invalid null stamp", id: "null", metadata: { fusionWorker: null }, visible: true },
    { label: "invalid depth-only stamp", id: "depth", metadata: { fusionWorker: { depth: 0 } }, visible: true },
    { label: "genuine factory stamp", id: "ordinary-worker", metadata: worker.metadata, visible: false },
    { label: "prefixed id without stamp", id: "s-w-missing", metadata: {}, visible: false },
    { label: "legacy valid worker stamp", id: "legacy-worker", metadata: { fusionWorker: { parentSessionId: "parent", taskId: "task" } }, visible: false },
  ])("uses the same identity rule for $label", ({ id, metadata, visible }) => {
    const state = createEmptySessionState({ id, workingDir: "/fixture" });
    state.metadata = metadata;
    state.turns.push({ kind: "user", text: "PreferenceVisibilitySentinel", at: 1 });
    store.save(state);
    expect(classifySessionForSearch({ id, incognitoType: null, metadata: JSON.stringify(metadata) }) !== null).toBe(visible);
    expect(store.listSummaryPage({ limit: 1 }).map(row => row.id)).toEqual(visible ? [id] : []);
    expect(store.listSearchableChatLines(id)).toHaveLength(visible ? 1 : 0);
    expect(store.searchTranscripts({ query: "PreferenceVisibilitySentinel" }).hits.map(hit => hit.sessionId)).toEqual(visible ? [id] : []);
  });
});

it("reindexes an ordinary preference excluded by the old index without changing the chat", () => {
  const ordinary = createEmptySessionState({ id: "old-preference", workingDir: "/fixture" });
  ordinary.metadata = preference;
  ordinary.turns.push({ kind: "user", text: "PreviouslyExcludedPreferenceSentinel", at: 1 });
  const hidden = createEmptySessionState({ id: "still-hidden", workingDir: "/fixture" });
  hidden.metadata = { ...preference, private: true };
  hidden.turns.push({ kind: "user", text: "PreviouslyExcludedPreferenceSentinel", at: 1 });
  store.save(ordinary); store.save(hidden); store.save(worker);
  store.searchTranscripts({ query: "PreviouslyExcludedPreferenceSentinel" });
  store.close();
  const db = new DatabaseCtor(join(dir, "sessions.sqlite"));
  const before = db.prepare("SELECT updated_at FROM sessions WHERE id = ?").get(ordinary.id);
  // Persist exactly the old classifier's cache: up-to-date state, null source,
  // no text. A timestamp-only stale check will never reconsider this chat.
  db.prepare("DELETE FROM session_search_lines WHERE session_id = ?").run(ordinary.id);
  db.prepare("UPDATE session_search_state SET source = NULL WHERE session_id = ?").run(ordinary.id);
  db.close();
  store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") });
  expect(store.searchTranscripts({ query: "PreviouslyExcludedPreferenceSentinel" }).hits.map(hit => hit.sessionId)).toEqual([ordinary.id]);
  const after = new DatabaseCtor(join(dir, "sessions.sqlite"));
  expect(after.prepare("SELECT updated_at FROM sessions WHERE id = ?").get(ordinary.id)).toEqual(before);
  expect(after.prepare("SELECT source FROM session_search_state WHERE session_id IN (?, ?)").all(hidden.id, worker.id)).toEqual([{ source: null }, { source: null }]);
  expect(after.prepare("SELECT COUNT(*) AS n FROM session_search_lines WHERE session_id IN (?, ?)").get(hidden.id, worker.id)).toEqual({ n: 0 });
  after.close();
});
