import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { SessionPickerEntry } from "../tui-state.js";
import { createSessionPickerSearchIndex } from "./session-search-index.js";

describe("picker search — Trash invalidation", () => {
  let dir: string;
  let store: SessionStore;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "atomic-agent-picker-trash-"));
    store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") });
  });

  afterEach(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([false, true])("invalidates titles, text and FTS snippets and restores them after an external=%s move", external => {
    for (const id of ["listed", "fts-only"]) {
      const state = createEmptySessionState({ id, workingDir: "/w" });
      state.updatedAt = 1;
      state.turns.push({ kind: "user", text: "trashTextSentinel", at: 1 });
      expect(store.save(state)).toBe(true);
    }
    const stale = [store.load("listed")!, store.load("fts-only")!];
    const entries: SessionPickerEntry[] = [{
      sessionId: "listed", preview: "trashTitleSentinel", updatedAt: 1,
      workingDir: "/w", turnCount: 1, stepCount: 0, pinned: false,
    }];
    const queue: Array<() => void> = [];
    const source = vi.fn((id: string) => store.listSearchableChatLines(id));
    const index = createSessionPickerSearchIndex({
      index: {
        sync: budget => store.syncTranscriptIndex(budget),
        match: query => store.matchTranscripts({ query }),
        version: () => store.sessionSearchVersion(),
        isSearchable: id => store.isSessionSearchable(id),
        subscribe: listener => store.subscribeSessionSearch(listener),
      },
      source,
      schedule: task => queue.push(task),
    });
    const flush = () => {
      let n = 0;
      while (queue.length && n++ < 10_000) queue.shift()!();
      expect(queue).toHaveLength(0);
    };
    const writer = external ? new SessionStore({ dbFile: join(dir, "sessions.sqlite") }) : store;
    try {
      index.search(entries, "trashTextSentinel");
      flush();
      expect(index.search(entries, "trashTitleSentinel").map(row => row.sessionId)).toEqual(["listed"]);
      const initialText = index.search(entries, "trashTextSentinel");
      expect(initialText.map(row => row.sessionId).sort()).toEqual(["fts-only", "listed"]);
      expect(initialText.find(row => row.sessionId === "fts-only")?.preview).toContain("trashTextSentinel");

      for (const state of stale) writer.setSessionTrashed(state.id, true, 1_000);
      const inTrash = stale.map(state => writer.load(state.id)!);
      for (const state of stale) store.save(state);
      expect(store.load("listed")?.updatedAt).toBe(1);
      source.mockClear();

      expect(index.search(entries, "trashTitleSentinel")).toEqual([]);
      expect(index.search(entries, "trashTextSentinel")).toEqual([]);
      flush();
      expect(index.search(entries, "")).toEqual([]);
      expect(index.search(entries, "trashTitleSentinel")).toEqual([]);
      expect(index.search(entries, "trashTextSentinel")).toEqual([]);
      expect(store.matchTranscripts({ query: "trashTextSentinel" })).toEqual([]);
      expect(source).not.toHaveBeenCalled();

      for (const state of stale) writer.setSessionTrashed(state.id, false, 2_000);
      for (const state of inTrash) store.save(state);
      index.search(entries, "trashTextSentinel");
      flush();
      expect(index.search(entries, "trashTitleSentinel").map(row => row.sessionId)).toEqual(["listed"]);
      expect(index.search(entries, "trashTextSentinel").map(row => row.sessionId).sort()).toEqual(["fts-only", "listed"]);
      expect(store.load("listed")?.metadata?.trashed).toBeUndefined();
      expect(store.load("listed")?.updatedAt).toBe(1);
      expect(store.load("listed")?.birthId).toBe(stale[0]!.birthId);
    } finally {
      index.dispose();
      if (external) writer.close();
    }
  });
});
