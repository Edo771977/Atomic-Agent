import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Database } from "../native/load-better-sqlite3.js";
import { TaskStore } from "./task-store.js";
import { BOARD_CARD_LIMIT, BOARD_ENTRY_LIMIT } from "./task-board.js";

describe("passive task board storage boundaries", () => {
  let tmp: string;
  let dbFile: string;
  let store: TaskStore;
  let identities: Map<string, {birthId: string; incognito: boolean}>;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "board-scope-"));
    dbFile = join(tmp, "tasks.sqlite");
    identities = new Map([
      ["ordinary", {birthId: "birth-A", incognito: false}],
      ["private", {birthId: "birth-P", incognito: true}],
      ["unproven", {birthId: "legacy", incognito: false}],
    ]);
    store = new TaskStore({dbFile, boardSessionIdentity: id => identities.get(id) ?? null,
      isIncognitoSession: id => identities.get(id)?.incognito === true});
  });
  afterEach(() => { store.close(); rmSync(tmp, {recursive:true, force:true}); });
  const create = (sessionId: string | null, id?: string) =>
    store.create({sessionId, userMessage:"inert placeholder", origin:"http", maxAttempts:1, ...(id ? {id} : {})}, 1);

  it("omits unbound, unknown, private and unverifiable session identities before recording metadata", () => {
    const ordinary = create("ordinary");
    for (const id of [null, "missing", "private", "unproven"]) {
      const task = create(id);
      expect(store.updateBoardCard(task.id, {note:"ordinary fixture text"})).toBeNull();
    }
    expect(store.boardCards().map(card => card.task.id)).toEqual([ordinary.id]);
    const db = new Database(dbFile);
    try { expect(db.prepare("SELECT count(*) AS n FROM task_board").get()).toEqual({n:0}); }
    finally { db.close(); }
  });

  it("omits stale metadata when the session birth changes, even with the same task and session ids", () => {
    const task = create("ordinary");
    expect(store.updateBoardCard(task.id, {note:"older metadata", lane:"review"}, 2)).toMatchObject({note:"older metadata"});
    identities.set("ordinary", {birthId:"birth-B",incognito:false});
    expect(store.boardCards()[0]).toMatchObject({note:null,lane:"todo",laneSource:"status"});
    expect(store.updateBoardCard(task.id, {assignee:"reviewer"}, 3)).toMatchObject({note:null,lane:"todo",assignee:"reviewer"});
    expect(store.get(task.id)?.status).toBe("pending");
  });

  it("never fetches board metadata for a task the host does not expose", () => {
    const task = create("ordinary");
    const allowed = vi.fn(() => false);
    expect(store.boardCards({}, allowed)).toEqual([]);
    expect(allowed).toHaveBeenCalledWith(expect.objectContaining({id:task.id}));
    expect(store.updateBoardCard(task.id, {note:"unpublished fixture"}, 2)).toMatchObject({task:{status:"pending"}});
  });

  it("omits a malformed stored note in the projection while keeping its valid lane", () => {
    const task = create("ordinary");
    store.updateBoardCard(task.id, {lane:"review",note:"ordinary"},2);
    const db = new Database(dbFile);
    try {
      for (const note of ["x".repeat(12_000), "one\u001btwo"]) {
        db.prepare("UPDATE task_board SET note = ? WHERE task_id = ?").run(note,task.id);
        expect(store.boardCards()[0]).toMatchObject({lane:"review",note:null});
      }
    } finally { db.close(); }
  });

  it("cleans rebindings and deletions in the same SQL writer even without a board-aware caller", () => {
    const task = create("ordinary");
    identities.set("other", {birthId:"birth-C",incognito:false});
    store.updateBoardCard(task.id,{note:"ordinary"},2);
    const db = new Database(dbFile);
    try {
      db.prepare("UPDATE tasks SET session_id = ? WHERE id = ?").run("other",task.id);
      expect(db.prepare("SELECT count(*) AS n FROM task_board").get()).toEqual({n:0});
      store.updateBoardCard(task.id,{note:"new ordinary"},3);
      db.prepare("DELETE FROM tasks WHERE id = ?").run(task.id);
      expect(db.prepare("SELECT count(*) AS n FROM task_board").get()).toEqual({n:0});
      expect(store.boardCards()).toEqual([]);
    } finally { db.close(); }
  });

  it("bounds the visible window and the stored metadata while allowing existing cards to change", () => {
    const ordinary = create("ordinary");
    store.updateBoardCard(ordinary.id,{note:"ordinary"},2);
    for (let i=0; i<BOARD_CARD_LIMIT; i++) create("ordinary",`fixture-${i}`);
    expect(store.boardCards({limit:10_000})).toHaveLength(BOARD_CARD_LIMIT);
    const db = new Database(dbFile);
    try {
      db.prepare(`
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < ?)
        INSERT INTO task_board (task_id,task_created_at,session_id,session_birth,updated_at)
        SELECT 'quota-fixture-' || i, 1, 'ordinary', 'birth-A', 1 FROM n
      `).run(BOARD_ENTRY_LIMIT-1);
      expect(() => store.updateBoardCard("fixture-0",{lane:"review"},3)).toThrow(/stored-card limit/);
      expect(store.updateBoardCard(ordinary.id,{lane:"review"},3)).toMatchObject({lane:"review",note:"ordinary"});
      expect(store.get("fixture-0")?.status).toBe("pending");
    } finally { db.close(); }
  });

  it("bounds and validates inputs at the store boundary, without updating queue fields", () => {
    const task = create("ordinary");
    expect(() => store.updateBoardCard(task.id, {note:"x".repeat(2001)})).toThrow(/note/);
    expect(() => store.updateBoardCard(task.id, {note:"one\u001btwo"})).toThrow(/note/);
    expect(store.get(task.id)).toEqual(task);
    expect(store.boardCards()[0]).toMatchObject({note:null,boardUpdatedAt:null});
  });
});
