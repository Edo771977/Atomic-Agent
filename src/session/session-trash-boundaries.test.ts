import { Database as DatabaseCtor } from "../native/load-better-sqlite3.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionStore } from "./session-store.js";
import { createEmptySessionState } from "./session-state.js";


// ATO-2332: a chat in the desktop's Trash is left out of search and its hit read.
describe("session search and the Trash flag", () => {
  let tmp: string;
  let store: SessionStore;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "atomic-agent-sess-trash-"));
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  function chat(id: string, text: string): void {
    store.save({
      ...createEmptySessionState({ id, workingDir: "/w" }),
      turns: [
        { kind: "user", text, at: 1 },
        { kind: "assistant_reply", text: "noted", at: 2 },
      ],
    });
  }
  const trash = (id: string, trashed: boolean) => { const state = store.load(id)!; const next = { ...state, metadata: { ...state.metadata, trashed } }; store.save(next); return next; };
  const found = (query: string) =>
    [...new Set(store.searchTranscripts({ query }).hits.map((h) => h.sessionId))].sort();

  it("reuses the prepared Trash visibility projection and reads current metadata", () => {
    chat("s1", "visible");
    const probe = new DatabaseCtor(":memory:");
    const prototype = Object.getPrototypeOf(probe);
    probe.close();
    const prepare = vi.spyOn(prototype, "prepare");
    expect(store.isSessionTrashVisible("s1")).toBe(true);
    expect(store.isSessionTrashVisible("missing")).toBe(false);
    store.save({ ...store.load("s1")!, metadata: { private: true } });
    expect(store.isSessionTrashVisible("s1")).toBe(false);
    expect(prepare.mock.calls.filter(([sql]) => String(sql).includes("AS incognitoType"))).toHaveLength(0);
  });

  it("hides a chat trashed after it was indexed, and shows it again once restored", () => {
    chat("s1", "the staging password rotation plan");
    chat("s2", "staging deploy notes");
    expect(found("staging")).toEqual(["s1", "s2"]);
    expect(store.listSearchableChatLines("s1").length).toBeGreaterThan(0);

    expect(trash("s1", true)?.metadata?.trashed).toBe(true);
    expect(found("staging")).toEqual(["s2"]);
    expect(store.listSearchableChatLines("s1")).toEqual([]);

    trash("s1", false);
    expect(found("staging")).toEqual(["s1", "s2"]);
    expect(store.listSearchableChatLines("s1").length).toBeGreaterThan(0);
  });

  it("a chat trashed before the first search is hidden, and searchable once restored", () => {
    chat("s1", "quarterly budget draft");
    trash("s1", true);
    expect(found("budget")).toEqual([]);
    trash("s1", false);
    expect(found("budget")).toEqual(["s1"]);
  });

  it.each([false, true])("keeps Trash hidden for empty and nonempty queries, indexed=%s", (indexed) => {
    chat("s1", "trashBoundarySentinel");
    if (indexed) store.syncTranscriptIndex(10);
    store.setSessionTrashed("s1", true);
    for (const query of ["", "trashBoundarySentinel"]) {
      expect(store.matchTranscripts({ query })).toEqual([]);
      expect(store.searchTranscripts({ query }).hits).toEqual([]);
    }
    expect(store.isSessionSearchable("s1")).toBe(false);
  });

  it("keeps a restored flag against an equal-clock stale save in memory and on disk", () => {
    chat("s1", "trashBoundarySentinel");
    store.setSessionTrashed("s1", true, 1000);
    const stale = store.load("s1")!;
    store.setSessionTrashed("s1", false, 1000);
    store.save(stale);
    expect(store.load("s1")?.metadata?.trashed).toBeUndefined();
    store.close();
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
    expect(store.load("s1")?.metadata?.trashed).toBeUndefined();
  });

  it.each([false, true])("a permanently deleted chat cannot return from stale save, trashed=%s", (trashed) => {
    chat("s1", "deletedSentinel");
    const stale = store.load("s1")!;
    const other = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
    try {
      if (trashed) other.setSessionTrashed("s1", true);
      other.delete("s1");
      store.save({ ...stale, updatedAt: Date.now() + 1000 });
      store.finishTurn(stale);
      expect(store.insertMissing([stale])).toEqual([]);
      expect(store.load("s1")).toBeNull();
      expect(store.isSessionSearchable("s1")).toBe(false);
      expect(found("deletedSentinel")).toEqual([]);
    } finally { other.close(); }
    store.close();
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
    store.save(stale);
    expect(store.load("s1")).toBeNull();
    chat("fresh-id", "new conversation");
    expect(store.load("fresh-id")).not.toBeNull();
  });

  it.each([undefined, ""])("blocks a forged stale copy with birthId=%s against any deleted birth", birthId => {
    chat("forged-birth", "deletedSentinel");
    const stale = { ...store.load("forged-birth")!, birthId };
    store.delete(stale.id);
    expect(store.save(stale)).toBe(false);
    store.finishTurn(stale);
    expect(store.insertMissing([stale])).toEqual([]);
    expect(store.load(stale.id)).toBeNull();
    store.close();
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
    expect(store.save(stale)).toBe(false);
    expect(store.load(stale.id)).toBeNull();
    const fresh = createEmptySessionState({ id: stale.id, workingDir: "/w" });
    expect(store.save(fresh)).toBe(true);
    expect(store.load(stale.id)?.birthId).toBe(fresh.birthId);
  });

  it("a stale finish preserves ownership of the newer birth", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    chat("reused", "old"); const stale = store.load("reused")!;
    now.mockReturnValue(2000); store.delete("reused");
    now.mockReturnValue(3000);
    store.save(createEmptySessionState({ id: "reused", workingDir: "/w" }));
    expect(store.beginTurn("reused")).toBe(true);
    store.finishTurn(stale);
    store.releaseOwnTurns({ status: "pending", lastError: null });
    expect(store.load("reused")?.status).toBe("pending");
    expect(store.liveTurnElsewhere("reused")).toBe(false);
  });

  it.each(["save", "finishTurn", "insertMissing"] as const)("allows a new birth for a reused id via %s, without admitting the old birth", (writer) => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    chat("api-0123456789abcdef", "first");
    const stale = store.load("api-0123456789abcdef")!;
    now.mockReturnValue(2000);
    store.delete(stale.id);
    now.mockReturnValue(3000);
    const fresh = { ...createEmptySessionState({ id: stale.id, workingDir: "/w" }),
      turns: [{ kind: "user" as const, text: "second", at: 3000 }] };
    if (writer === "insertMissing") expect(store.insertMissing([fresh])).toEqual([fresh.id]);
    else store[writer](fresh);
    expect(store.load(fresh.id)?.turns).toEqual(fresh.turns);
    const db = new DatabaseCtor(join(tmp, "sessions.sqlite"));
    try { expect(db.prepare("SELECT id FROM session_tombstones WHERE id = ?").get(fresh.id)).toEqual({ id: fresh.id }); }
    finally { db.close(); }
    store.save({ ...stale, updatedAt: 5000 });
    store.finishTurn(stale);
    expect(store.load(fresh.id)?.turns).toEqual(fresh.turns);
  });

  it("keeps no incognito tombstone on disk and rejects same-process late saves", () => {
    const state = createEmptySessionState({ id: "incognito-deleted-id", workingDir: "/w", incognito: store.newIncognitoMark() });
    store.save(state);
    const stale = store.load(state.id)!;
    store.delete(state.id);
    const db = new DatabaseCtor(join(tmp, "sessions.sqlite"));
    try { expect(db.prepare("SELECT * FROM session_tombstones WHERE id = ?").get(state.id)).toBeUndefined(); }
    finally { db.close(); }
    store.save(stale);
    store.finishTurn(stale);
    expect(store.insertMissing([stale])).toEqual([]);
    expect(store.load(state.id)).toBeNull();
    const fresh = { ...createEmptySessionState({ id: state.id, workingDir: "/w" }), createdAt: Date.now() + 1000 };
    store.save(fresh);
    expect(store.load(state.id)?.createdAt).toBe(fresh.createdAt);
    store.save(stale);
    expect(store.load(state.id)?.createdAt).toBe(fresh.createdAt);
  });

  it.each([false, true])("keeps public tombstones when a reused incognito birth is deleted, memory=%s", memory => {
    if (memory) { store.close(); store = new SessionStore({ dbFile: ":memory:" }); }
    const publicBirth = createEmptySessionState({ id: "public-then-private", workingDir: "/w" });
    expect(store.save(publicBirth)).toBe(true);
    store.delete(publicBirth.id);
    expect(store.save(publicBirth)).toBe(false);
    const privateBirth = createEmptySessionState({ id: publicBirth.id, workingDir: "/w", incognito: store.newIncognitoMark() });
    expect(privateBirth.birthId).not.toBe(publicBirth.birthId);
    expect(store.save(privateBirth)).toBe(true);
    store.delete(privateBirth.id);
    expect(store.save(publicBirth)).toBe(false);
    store.finishTurn(publicBirth);
    expect(store.insertMissing([publicBirth])).toEqual([]);
    expect(store.load(publicBirth.id)).toBeNull();
    if (!memory) {
      const db = new DatabaseCtor(join(tmp, "sessions.sqlite"));
      try {
        expect(db.prepare("SELECT birth_id FROM session_tombstones WHERE id = ?").all(publicBirth.id))
          .toEqual([{ birth_id: publicBirth.birthId }]);
      } finally { db.close(); }
      store.close();
      store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
      expect(store.save(publicBirth)).toBe(false);
      expect(store.load(publicBirth.id)).toBeNull();
    }
    const fresh = createEmptySessionState({ id: publicBirth.id, workingDir: "/w" });
    expect(store.save(fresh)).toBe(true);
    expect(store.load(fresh.id)?.birthId).toBe(fresh.birthId);
  });

  it("prunes tombstones older than 30 days on open and deletion, preserving the boundary", () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const ttl = 30 * 24 * 60 * 60 * 1000;
    const db = new DatabaseCtor(join(tmp, "sessions.sqlite"));
    try {
      const insert = db.prepare("INSERT INTO session_tombstones (id, deleted_at) VALUES (?, ?)");
      insert.run("expired", now - ttl - 1);
      insert.run("boundary", now - ttl);
      insert.run("recent", now);
      store.close();
      store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
      expect(db.prepare("SELECT id FROM session_tombstones ORDER BY id").all()).toEqual([{ id: "boundary" }, { id: "recent" }]);
      clock.mockReturnValue(now + ttl + 1);
      chat("new-delete", "hello"); store.delete("new-delete");
      expect(db.prepare("SELECT id FROM session_tombstones ORDER BY id").all()).toEqual([{ id: "new-delete" }]);
    } finally { db.close(); }
  });

  it.each([1000, 500])("allows a genuinely new birth at clock %s without a pause", clock => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    chat("same-clock", "old"); const stale = store.load("same-clock")!;
    store.delete(stale.id);
    now.mockReturnValue(clock);
    const fresh = createEmptySessionState({ id: stale.id, workingDir: "/w" });
    store.save(fresh);
    expect(store.load(stale.id)?.birthId).toBe(fresh.birthId);
    expect(store.load(stale.id)).not.toBeNull();
    store.save({ ...stale, createdAt: 9999999999999, updatedAt: 9999999999999 });
    expect(store.load(stale.id)?.birthId).toBe(fresh.birthId);
    store.delete(fresh.id);
    store.save({ ...stale, createdAt: 9999999999999 });
    expect(store.load(stale.id)).toBeNull();
  });

  it("preserves stored Trash against a stale save on disk, with incremental notifications", () => {
    chat("s1", "trashBoundarySentinel");
    const stale = store.load("s1")!;
    const changes: Array<string | undefined> = [];
    const unsubscribe = store.subscribeSessionSearch((id) => { changes.push(id); });
    store.setSessionTrashed("s1", true, 1000);
    store.save(stale);
    expect(store.load("s1")?.metadata?.trashed).toBe(true);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.every((id) => id === "s1")).toBe(true);
    unsubscribe();
    store.close();
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
    expect(store.load("s1")?.metadata?.trashed).toBe(true);
    expect(found("trashBoundarySentinel")).toEqual([]);
  });
});
