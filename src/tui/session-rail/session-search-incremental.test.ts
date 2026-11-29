import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import type { SessionPickerEntry } from "../tui-state.js";
import { createSessionPickerSearchIndex } from "./session-search-index.js";

it("becomes and stays ready with 5000 real sessions and a foreign save every 50 ticks", () => {
  const dir = mkdtempSync(join(tmpdir(), "w142-incremental-"));
  const store = new SessionStore({ dbFile: join(dir, "sessions.sqlite") });
  const queue: Array<() => void> = [];
  const sessions = Array.from({ length: 5000 }, (_, n) => {
    const state = createEmptySessionState({ id: `s${n}`, workingDir: "/fixture" });
    state.turns.push({ kind: "user", text: "incremental sentinel", at: 1 });
    return state;
  });
  const foreign = createEmptySessionState({ id: "background-channel", workingDir: "/fixture" });
  foreign.turns.push({ kind: "user", text: "unrelated background work", at: 1 });
  const entries: SessionPickerEntry[] = sessions.map(s => ({ sessionId: s.id, preview: "sentinel title", updatedAt: s.updatedAt, workingDir: s.workingDir, turnCount: 1, stepCount: 0, pinned: false }));
  const reads = vi.fn((id: string) => store.listSearchableChatLines(id));
  const eligible = vi.fn((id: string) => store.isSessionSearchable(id));
  try {
    store.getDatabaseHandleForRetention().transaction(() => { for (const s of sessions) store.save(s); store.save(foreign); })();
    const controller = createSessionPickerSearchIndex({
      index: { version: () => store.sessionSearchVersion(), subscribe: fn => store.subscribeSessionSearch(fn),
        isSearchable: eligible, sync: n => store.syncTranscriptIndex(n), match: q => store.matchTranscripts({ query: q }) },
      source: reads, schedule: task => queue.push(task),
    });
    controller.search(entries, "sentinel");
    let ticks = 0;
    while (queue.length && ticks < 2000) {
      queue.shift()!(); ticks++;
      if (ticks % 50 === 0) { foreign.updatedAt++; store.save(foreign); controller.search(entries, "sentinel"); }
    }
    expect(controller.building(entries, "sentinel")).toBe(false);
    expect(controller.search(entries, "sentinel")).toHaveLength(5000);
    const readCount = reads.mock.calls.length, eligibilityCount = eligible.mock.calls.length;
    foreign.updatedAt++; store.save(foreign);
    expect(controller.building(entries, "sentinel")).toBe(false);
    expect(controller.search(entries, "sentinel")).toHaveLength(5000);
    while (queue.length) queue.shift()!();
    expect(reads.mock.calls.length).toBe(readCount);
    expect(eligible.mock.calls.length - eligibilityCount).toBeLessThan(5);
    expect(controller.search(entries, "newneedle")).toEqual([]);
    sessions[4999]!.turns.push({ kind: "user", text: "newneedle", at: 2 });
    sessions[4999]!.updatedAt++;
    store.save(sessions[4999]!);
    controller.search(entries, "newneedle");
    while (queue.length) queue.shift()!();
    expect(controller.search(entries, "newneedle").map(row => row.sessionId)).toEqual(["s4999"]);
    expect(reads.mock.calls.length).toBe(readCount);
    sessions[0]!.incognito = { since: 1, owner: "fixture" };
    store.save(sessions[0]!);
    expect(controller.search(entries, "sentinel").some(e => e.sessionId === "s0")).toBe(false);
    expect(controller.building(entries, "sentinel")).toBe(false);
    controller.dispose();
  } finally { store.close(); rmSync(dir, { force: true, recursive: true }); }
}, 30_000);
