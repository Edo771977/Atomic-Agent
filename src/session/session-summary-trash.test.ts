import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { userTurn } from "./conversation-turn.js";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState, recordTurn } from "./session-state.js";
import { sessionSummaryCursorAfter } from "./session-summary-page.js";

describe("SessionStore.listSummaryPage — Trash boundaries", () => {
  let tmp: string;
  let store: SessionStore;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "atomic-agent-summary-trash-"));
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
  });

  afterEach(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  function chat(id: string, updatedAt: number) {
    const state = {
      ...recordTurn(createEmptySessionState({ id, workingDir: "/w" }), userTurn(`chat ${id}`)),
      updatedAt,
    };
    expect(store.save(state)).toBe(true);
    return state;
  }

  it("excludes Trash before the page limit and cursor are applied", () => {
    for (let n = 0; n < 8; n += 1) chat(`s-${n}`, 1_000 + n);
    for (const id of ["s-7", "s-6", "s-3"]) {
      expect(store.setSessionTrashed(id, true, 2_000)).not.toBeNull();
    }

    const first = store.listSummaryPage({ limit: 2 });
    expect(first.map(row => row.id)).toEqual(["s-5", "s-4"]);
    const firstCursor = sessionSummaryCursorAfter(first);
    if (!firstCursor) throw new Error("the first summary page must have a cursor");
    const second = store.listSummaryPage({ limit: 2, after: firstCursor });
    expect(second.map(row => row.id)).toEqual(["s-2", "s-1"]);
    const secondCursor = sessionSummaryCursorAfter(second);
    if (!secondCursor) throw new Error("the second summary page must have a cursor");
    const third = store.listSummaryPage({ limit: 2, after: secondCursor });
    expect(third.map(row => row.id)).toEqual(["s-0"]);
  });

  it("does not let keepId reintroduce a chat in Trash", () => {
    chat("kept", 1_000);
    chat("trashed-open", 2_000);
    expect(store.setSessionTrashed("trashed-open", true, 3_000)).not.toBeNull();

    const rows = store.listSummaryPage({ limit: 1, excludeArchived: true, keepId: "trashed-open" });
    expect(rows.map(row => row.id)).toEqual(["kept"]);
  });

  it("lists a restored chat again without changing its birth identity", () => {
    const state = chat("restored", 1_000);
    expect(store.setSessionTrashed(state.id, true, 2_000)).not.toBeNull();
    const inTrash = store.listSummaryPage({ limit: 2 }).map(row => row.id);
    const restored = store.setSessionTrashed(state.id, false, 3_000);
    const afterRestore = store.listSummaryPage({ limit: 2 }).map(row => row.id);

    expect({ inTrash, afterRestore }).toEqual({ inTrash: [], afterRestore: [state.id] });
    expect(restored?.birthId).toBe(state.birthId);
    expect(store.load(state.id)?.birthId).toBe(state.birthId);
    expect(store.load(state.id)?.updatedAt).toBe(state.updatedAt);
  });
});
