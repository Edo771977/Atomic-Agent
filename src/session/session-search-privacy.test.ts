import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState } from "./session-state.js";

let dir: string, store: SessionStore;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "w142-search-")); store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") }); });
afterEach(() => { store.close(); rmSync(dir, { force: true, recursive: true }); });

it.each(["private", "hidden", "withheld", "internal", "subagent", "incognito"])("excludes %s sentinel before reading or writing the search cache", flag => {
  const state = createEmptySessionState({ id: flag, workingDir: "/fixture" });
  const sentinel = `w142${flag}Sentinel`;
  state.turns.push({ kind: "user", text: sentinel, at: 1 });
  if (flag === "incognito") state.incognito = { since: 1, owner: "fixture" };
  else state.metadata = { [flag]: true };
  store.save(state);
  expect(store.searchTranscripts({ query: sentinel }).hits).toEqual([]);
  expect(store.listSearchableChatLines(state.id)).toEqual([]);
  const db = store.getDatabaseHandleForRetention();
  expect(db.prepare("SELECT text FROM session_search_lines WHERE session_id = ?").all(state.id)).toEqual([]);
});

it.each(["private", "hidden", "withheld", "incognito"])("purges an already indexed chat on a %s transition even with the same updatedAt", flag => {
  const state = createEmptySessionState({ id: "changing", workingDir: "/fixture" });
  state.turns.push({ kind: "user", text: "w142VisibilitySentinel", at: 1 });
  store.save(state);
  expect(store.searchTranscripts({ query: "w142VisibilitySentinel" }).hits).toHaveLength(1);
  if (flag === "incognito") state.incognito = { since: 1, owner: "fixture" };
  else state.metadata = { [flag]: true };
  store.save(state);
  expect(store.searchTranscripts({ query: "w142VisibilitySentinel" }).hits).toEqual([]);
  expect(store.getDatabaseHandleForRetention().prepare("SELECT text FROM session_search_lines WHERE session_id = ?").all(state.id)).toEqual([]);
});

it("does not index the deferred previousReplies archive", () => {
  const state = createEmptySessionState({ id: "archive", workingDir: "/fixture" });
  state.turns.push({ kind: "user", text: "ordinary current text", at: 1 });
  state.metadata = { previousReplies: [{ text: "w142DeferredArchiveSentinel" }] };
  store.save(state);
  // Even a legacy/candidate payload that really contains the deferred field
  // cannot expand the transcript projection into archived variants.
  store.getDatabaseHandleForRetention().prepare("UPDATE sessions SET payload = json_set(payload, '$.previousReplies', json(?)) WHERE id = ?")
    .run(JSON.stringify([{ turnIndex: 0, replies: [{ text: "w142DeferredArchiveSentinel" }] }]), state.id);
  expect(store.searchTranscripts({ query: "w142DeferredArchiveSentinel" }).hits).toEqual([]);
  expect(JSON.stringify(store.getDatabaseHandleForRetention().prepare("SELECT text FROM session_search_lines").all())).not.toContain("w142DeferredArchiveSentinel");
});
