import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState } from "./session-state.js";

it("persists a session even when FTS cleanup fails and rebuilds its index later", () => {
  const dir = mkdtempSync(join(tmpdir(), "w142-fts-failure-"));
  const store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") });
  try {
    const state = createEmptySessionState({ id: "changed", workingDir: "/fixture" });
    state.turns.push({ kind: "user", text: "oldindexsentinel", at: 1 });
    store.save(state); store.searchTranscripts({ query: "oldindexsentinel" });
    const db = store.getDatabaseHandleForRetention();
    db.exec("CREATE TRIGGER broken_search BEFORE DELETE ON session_search_lines BEGIN SELECT RAISE(ABORT, 'fixture FTS failure'); END");
    state.turns = [{ kind: "user", text: "savednewvalue", at: 2 }]; state.updatedAt++;
    expect(() => store.save(state)).not.toThrow();
    expect(store.load(state.id)?.turns).toEqual(state.turns);
    expect(store.matchTranscripts({ query: "oldindexsentinel" })).toEqual([]);
    db.exec("DROP TRIGGER broken_search");
    expect(store.searchTranscripts({ query: "savednewvalue" }).hits.map(hit => hit.sessionId)).toEqual([state.id]);
    expect(store.matchTranscripts({ query: "oldindexsentinel" })).toEqual([]);
  } finally { store.close(); rmSync(dir, { force: true, recursive: true }); }
});
