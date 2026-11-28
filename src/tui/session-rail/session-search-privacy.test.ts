import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { SessionPickerEntry } from "../tui-state.js";
import { createSessionPickerSearchIndex } from "./session-search-index.js";

let store: SessionStore, dir: string, closed: boolean;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "w142-picker-")); store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") }); closed = false; });
afterEach(() => { if (!closed) store.close(); rmSync(dir, { force: true, recursive: true }); });
const entry = (id: string): SessionPickerEntry => ({ sessionId: id, preview: "w142TitleSentinel", updatedAt: 1, workingDir: "/fixture", turnCount: 1, stepCount: 0, pinned: false });
function chat(id: string) {
  const state = createEmptySessionState({ id, workingDir: "/fixture" });
  state.turns.push({ kind: "user", text: "w142TextSentinel", at: 1 });
  return state;
}
function setup() {
  const queue: Array<() => void> = [];
  const source = vi.fn((id: string) => store.listSearchableChatLines(id));
  const isSearchable = vi.fn((id: string) => store.isSessionSearchable(id));
  const index = createSessionPickerSearchIndex({
    index: { sync: n => store.syncTranscriptIndex(n), match: query => store.matchTranscripts({ query }),
      version: () => store.sessionSearchVersion(), isSearchable,
      subscribe: listener => store.subscribeSessionSearch(listener) },
    source, schedule: task => queue.push(task),
  });
  const flush = () => { let n = 0; while (queue.length && n++ < 10_000) queue.shift()!(); expect(queue).toHaveLength(0); };
  return { index, source, isSearchable, flush };
}

it.each(["private", "hidden", "withheld", "incognito"])("never caches %s titles, text or FTS hits, and rechecks visibility", flag => {
  const state = chat("private");
  if (flag === "incognito") state.incognito = { since: 1, owner: "fixture" };
  else state.metadata = { [flag]: true };
  store.save(state);
  const { index, source, flush } = setup();
  const entries = [entry(state.id)];
  index.search(entries, "w142"); flush();
  expect(index.search(entries, "w142")).toEqual([]);
  expect(source).not.toHaveBeenCalled();
});

it.each(["delete", "private", "hidden", "withheld", "incognito", "close"])("invalidates both cached titles and FTS snippets on %s with the identical list and query", change => {
  const state = chat("changing"); store.save(state);
  const { index, source, flush } = setup();
  const entries = [entry(state.id)];
  index.search(entries, "w142"); flush();
  expect(index.search(entries, "w142")).toHaveLength(1);
  const version = index.version();
  if (change === "delete") store.delete(state.id);
  else if (change === "close") { store.close(); closed = true; }
  else {
    if (change === "incognito") state.incognito = { since: 1, owner: "fixture" };
    else state.metadata = { [change]: true };
    store.save(state);
  }
  expect(index.version()).not.toBe(version);
  source.mockClear();
  expect(index.search(entries, "w142")).toEqual([]);
  flush();
  expect(index.search(entries, "w142")).toEqual([]);
  expect(source).not.toHaveBeenCalled();
});

it("invalidates after another connection changes visibility without changing the timestamp", () => {
  const state = chat("remote"); store.save(state);
  const { index, flush } = setup(); const entries = [entry(state.id)];
  index.search(entries, "w142"); flush();
  expect(index.search(entries, "w142")).toHaveLength(1);
  const other = new SessionStore({ dbFile: join(dir, "sessions.sqlite") });
  try { state.metadata = { private: true }; other.save(state); }
  finally { other.close(); }
  expect(index.search(entries, "w142")).toEqual([]);
  flush();
  expect(index.search(entries, "w142")).toEqual([]);
});

it("does not acknowledge an external privacy change as part of an unrelated local save", () => {
  const remote = chat("remote"), local = chat("local");
  store.save(remote); store.save(local);
  const { index, flush } = setup(); const entries = [entry(remote.id), entry(local.id)];
  index.search(entries, "w142"); flush();
  expect(index.search(entries, "w142")).toHaveLength(2);
  const other = new SessionStore({ dbFile: join(dir, "sessions.sqlite") });
  try { remote.incognito = { since: 1, owner: "fixture" }; other.save(remote); }
  finally { other.close(); }
  store.save(local);
  expect(index.search(entries, "w142").some(row => row.sessionId === remote.id)).toBe(false);
  flush();
  expect(index.search(entries, "w142").some(row => row.sessionId === remote.id)).toBe(false);
});

it("discards an answer invalidated while the index query is running", () => {
  const state = chat("changing"); store.save(state);
  const queue: Array<() => void> = [];
  let hide = false;
  const index = createSessionPickerSearchIndex({ index: {
    version: () => store.sessionSearchVersion(), isSearchable: id => store.isSessionSearchable(id),
    subscribe: listener => store.subscribeSessionSearch(listener), sync: n => store.syncTranscriptIndex(n),
    match: () => { if (hide) { state.metadata = { private: true }; store.save(state); } return []; },
  }, source: id => store.listSearchableChatLines(id), schedule: task => queue.push(task) });
  const entries = [entry(state.id)];
  index.search(entries, "initial"); while (queue.length) queue.shift()!();
  hide = true;
  expect(index.search(entries, "w142")).toEqual([]);
});

it.each(["", "w142"])("checks eligibility off the keystroke too, with 5000 rows (%s)", query => {
  const { index, isSearchable, flush } = setup();
  const entries = Array.from({ length: 5000 }, (_, i) => entry(`absent-${i}`));
  index.search(entries, query);
  expect(isSearchable).not.toHaveBeenCalled();
  flush();
});
