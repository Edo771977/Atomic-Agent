import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { SessionPickerEntry } from "../tui-state.js";
import { createSessionPickerSearchIndex } from "./session-search-index.js";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "w142-build-mutation-"));
  const store = new SessionStore({dbFile: join(dir, "sessions.sqlite")});
  const sessions = Array.from({length: 300}, (_, n) => {
    const state = createEmptySessionState({id: `s${n}`, workingDir: "/fixture"});
    state.turns.push({kind: "user", text: "needle", at: 1}); return state;
  });
  store.getDatabaseHandleForRetention().transaction(() => { for (const state of sessions) store.save(state); })();
  const entries: SessionPickerEntry[] = sessions.map(s => ({sessionId: s.id, preview: "needle", updatedAt: s.updatedAt, workingDir: s.workingDir, turnCount: 1, stepCount: 0, pinned: false}));
  const queue: Array<() => void> = [];
  let clock = 0;
  const index = createSessionPickerSearchIndex({
    index: {version: () => store.sessionSearchVersion(), subscribe: fn => store.subscribeSessionSearch(fn),
      isSearchable: id => { clock++; return store.isSessionSearchable(id) && !store.isArchived(id); }, sync: (n, id) => store.syncTranscriptIndex(n, id),
      match: (query, sessionId) => store.matchTranscripts({query, sessionId})},
    source: id => store.listSearchableChatLines(id), schedule: task => queue.push(task), now: () => clock,
  });
  const flush = () => { let n=0; while(queue.length && n++ < 2000) queue.shift()!(); expect(queue).toHaveLength(0); };
  return {store, sessions, entries, queue, index, flush, close() { index.dispose(); store.close(); rmSync(dir, {recursive: true, force: true}); }};
}
it.each(["delete", "archive", "incognito", "internal"])("keeps every other eligible row when %s occurs during construction", change => {
  const f = fixture();
  try {
    f.index.search(f.entries, ""); f.queue.shift()!();
    const state = f.sessions[0]!;
    if(change === "delete") f.store.delete(state.id);
    else if(change === "archive") f.store.setSessionArchived(state.id, true);
    else { if(change === "incognito") state.incognito = {since: 1, owner: "fixture"};
      else state.metadata = {[change === "archive" ? "archived" : "internal"]: true}; f.store.save(state); }
    expect(f.index.search(f.entries, "").some(row => row.sessionId === state.id)).toBe(false);
    f.flush();
    const expected = f.entries.slice(1).map(row => row.sessionId).sort();
    expect(f.index.building(f.entries, "")).toBe(false);
    expect(f.index.search(f.entries, "").map(row => row.sessionId).sort()).toEqual(expected);
    expect(f.index.search(f.entries, "needle").map(row => row.sessionId).sort()).toEqual(expected);
  } finally {f.close();}
});
it("keeps IDs unique when an admitted unchecked session is saved during construction", () => {
  const f = fixture();
  try {
    f.index.search(f.entries, ""); f.queue.shift()!();
    f.sessions[250]!.updatedAt++; f.store.save(f.sessions[250]!);
    f.flush();
    const expected = f.entries.map(row => row.sessionId).sort();
    expect(f.index.search(f.entries, "").map(row => row.sessionId).sort()).toEqual(expected);
    expect(f.index.search(f.entries, "needle").map(row => row.sessionId).sort()).toEqual(expected);
  } finally {f.close();}
});
