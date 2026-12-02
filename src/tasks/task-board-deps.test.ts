import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BOARD_DEPENDENCIES_MAX, checkDependencies } from "./task-board-deps.js";
import { Database } from "../native/load-better-sqlite3.js";
import { TaskStore } from "./task-store.js";

/** ATO-2498: cards that wait on other cards. */
describe("checkDependencies", () => {
  const exists = (id: string) => id.startsWith("t-");
  const none = new Map<string, string[]>();

  it("keeps unique trimmed ids, sorted", () => {
    expect(checkDependencies("t-a", [" t-c", "t-b", "t-c"], exists, none)).toEqual({ dependsOn: ["t-b", "t-c"] });
    expect(checkDependencies("t-a", [], exists, none)).toEqual({ dependsOn: [] });
  });

  it("refuses a non-list, itself, a missing task and too many", () => {
    expect(checkDependencies("t-a", "t-b", exists, none)).toHaveProperty("error");
    expect(checkDependencies("t-a", [3], exists, none)).toHaveProperty("error");
    expect(checkDependencies("t-a", ["t-a"], exists, none)).toEqual({ error: "a card cannot wait on itself" });
    expect(checkDependencies("t-a", ["x-1"], exists, none)).toEqual({ error: "dependency unavailable for this card" });
    const many = Array.from({ length: BOARD_DEPENDENCIES_MAX + 1 }, (_, i) => `t-${i}`);
    expect(checkDependencies("t-a", many, exists, none)).toHaveProperty("error");
  });

  it("refuses a cycle through cards already linked", () => {
    const edges = new Map([
      ["t-b", ["t-c"]],
      ["t-c", ["t-a"]],
    ]);
    expect(checkDependencies("t-a", ["t-b"], exists, edges)).toEqual({
      error: "that would make the cards wait on each other",
    });
    expect(checkDependencies("t-d", ["t-b"], exists, edges)).toEqual({ dependsOn: ["t-b"] });
  });
});

describe("TaskStore card dependencies", () => {
  let tmp: string;
  let dbFile: string;
  let store: TaskStore;
  let birthId: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "atomic-agent-board-deps-"));
    dbFile = join(tmp, "tasks.sqlite");
    birthId = "birth-1";
    store = new TaskStore({ dbFile, boardSessionIdentity: () => ({ birthId, incognito: false }) });
  });

  afterEach(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  const allow = () => true;
  const create = (sessionId = "chat") =>
    store.create({ sessionId, userMessage: "fixture", origin: "cli", maxAttempts: 1 });
  const depends = (id: string, value: unknown, allows = allow) =>
    store.updateBoardCard(id, {}, Date.now(), {
      expected: store.boardTarget(id, allow)!, allows, dependencies: { value },
    });

  it("only releases a dependent after actual completion, including manual paused claims", () => {
    const first = create();
    const next = create();
    expect(depends(next.id, [first.id])).not.toBeNull();
    store.updateBoardCard(first.id, { lane: "done" });
    expect(store.boardDependencies(next.id, allow)).toEqual({ dependsOn: [first.id], waiting: true });
    expect(store.markRunning(next.id)).toBeNull();
    store.pause(next.id);
    expect(store.markRunning(next.id, undefined, { fromPaused: true })).toBeNull();
    expect(store.markRunning(first.id)).not.toBeNull();
    store.markCompleted(first.id);
    const claimed = store.markRunning(next.id, undefined, { fromPaused: true })!;
    expect(claimed.status).toBe("running");
    expect(store.requiresBoardAttempt(claimed)).toBe(true);
    expect(store.createBoardAttempt(claimed, "chat", birthId, new AbortController().signal)).toBeDefined();
  });

  it("replaces edges atomically and withholds out-of-scope ends", () => {
    const first = create();
    const next = create();
    const foreign = create("foreign");
    const scoped = (task: { id: string }) => task.id !== first.id;
    depends(next.id, [first.id]);
    expect(() => depends(next.id, [foreign.id])).toThrow("dependency unavailable");
    expect(() => depends(first.id, [next.id])).toThrow("wait on each other");
    expect(store.boardDependencies(next.id, scoped)).toEqual({ dependsOn: [], waiting: true });
    expect(store.boardDependencies(next.id, allow)).toEqual({ dependsOn: [first.id], waiting: true });
    depends(next.id, []);
    expect(store.markRunning(next.id)?.status).toBe("running");
    expect(() => depends(next.id, [first.id])).toThrow("during a claim");
  });

  it("retains a closed dependency after predecessor removal", () => {
    const first = create();
    const next = create();
    depends(next.id, [first.id]);
    const other = new Database(dbFile);
    try { other.prepare("DELETE FROM tasks WHERE id = ?").run(first.id); }
    finally { other.close(); }
    expect(store.boardDependencies(next.id, allow)).toEqual({ dependsOn: [], waiting: true });
    expect(store.markRunning(next.id)).toBeNull();
    store.create({ id: first.id, sessionId: "chat", userMessage: "replacement", origin: "cli", maxAttempts: 1 }, first.createdAt);
    store.markRunning(first.id);
    store.markCompleted(first.id);
    expect(store.markRunning(next.id)).toBeNull();
  });

  it("rejects a guard from a replaced birth", () => {
    const first = create();
    const next = create();
    depends(next.id, [first.id]);
    store.markRunning(first.id);
    store.markCompleted(first.id);
    birthId = "birth-new";
    expect(store.markRunning(next.id)).toBeNull();
    expect(store.boardDependencies(next.id, allow)).toEqual({ dependsOn: [], waiting: true });
  });

  it("requires a fresh human edit after rebinding a dependent away and back", () => {
    const first = create();
    const next = create();
    depends(next.id, [first.id]);
    store.markRunning(first.id);
    store.markCompleted(first.id);
    const connection = new Database(dbFile);
    try {
      const rebind = connection.prepare("UPDATE tasks SET session_id = ? WHERE id = ?");
      rebind.run("other", next.id);
      rebind.run("chat", next.id);
    } finally { connection.close(); }
    expect(store.markRunning(next.id)).toBeNull();
    depends(next.id, [first.id]);
    expect(store.markRunning(next.id)?.status).toBe("running");
  });

  it("gives eligible cards the scheduler and drain slots ahead of waiting and stale-birth cards", () => {
    const first = create("waiting-chat");
    const finished = create("finished-chat");
    store.markRunning(finished.id);
    store.markCompleted(finished.id);
    const waiting = [create("waiting-chat"), create("waiting-chat")];
    const stale = [create("finished-chat"), create("finished-chat")];
    for (const card of waiting) depends(card.id, [first.id]);
    for (const card of stale) depends(card.id, [finished.id]);
    birthId = "birth-new";
    const ready = create("ready-chat");
    expect(store.listDue(Date.now(), 2).map(row => row.id)).toEqual([first.id, ready.id]);
    expect(store.listPending({ limit: 2 }).map(row => row.id)).toEqual([first.id, ready.id]);
    expect(store.listPending({ sessionId: "finished-chat", limit: 2 })).toEqual([]);
  });

  it("lets a previous writer claim ordinary tasks and denies it even a ready guarded card", () => {
    const first = create();
    const next = create();
    const ordinary = create();
    depends(next.id, [first.id]);
    store.markRunning(first.id);
    store.markCompleted(first.id);
    const connection = new Database(dbFile);
    try {
      const previousClaim = connection.prepare(`
        UPDATE tasks SET status = 'running', attempts = attempts + 1, started_at = ?
        WHERE id = ? AND status = 'pending'
      `);
      expect(previousClaim.run(100, next.id).changes).toBe(0);
      expect(previousClaim.run(100, ordinary.id).changes).toBe(1);
      expect(store.markRunning(next.id, 100)?.status).toBe("running");
      expect(connection.prepare("SELECT COUNT(*) AS n FROM task_board_claim_tickets").get()).toEqual({ n: 0 });
    } finally { connection.close(); }
  });
});
