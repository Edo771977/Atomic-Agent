import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Database } from "../native/load-better-sqlite3.js";
import { withTaskBoardAttempt } from "./task-board-attempt.js";
import { TaskStore } from "./task-store.js";
import {
  BOARD_COMMENT_MAX_LENGTH,
  BOARD_COMMENTS_KEPT_PER_TASK,
  validateBoardComment,
} from "./task-board-comments.js";

describe("TaskStore task board attempt", () => {
  let tmp: string;
  let dbFile: string;
  let store: TaskStore;
  let birthId: string;
  let incognito: boolean;
  const open = () => new TaskStore({
    dbFile, boardAttemptsEnabled: true,
    boardSessionIdentity: () => ({ birthId, incognito }),
  });

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "atomic-agent-board-comments-"));
    dbFile = join(tmp, "tasks.sqlite");
    birthId = "birth-1";
    incognito = false;
    store = open();
  });

  afterEach(() => {
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  const start = () => {
    const task = store.create({ sessionId: "chat", userMessage: "do it", origin: "cli", maxAttempts: 2 });
    return store.markRunning(task.id)!;
  };

  it("persists the bounded thread newest first across opens and scopes it by birth", async () => {
    const card = start();
    const attempt = store.createBoardAttempt(card, "chat", birthId, new AbortController().signal);
    expect(attempt).toBeDefined();
    await withTaskBoardAttempt(attempt, "chat", birthId, async () => {
      for (let i = 0; i < BOARD_COMMENTS_KEPT_PER_TASK + 3; i += 1) {
        expect(store.applyBoardAction(attempt!, { kind: "comment", text: `c${i}` }, 5_000)).not.toBeNull();
      }
    });
    store.close();
    store = open();
    const thread = store.listBoardComments(card.id, () => true, BOARD_COMMENTS_KEPT_PER_TASK + 3);
    expect(thread).toHaveLength(BOARD_COMMENTS_KEPT_PER_TASK);
    expect(thread?.[0]).toMatchObject({ author: "agent", text: "c202" });
    expect(thread?.at(-1)?.text).toBe("c3");
    birthId = "birth-replacement";
    expect(store.listBoardComments(card.id, () => true)).toEqual([]);
  });

  it("requires the actual claim object, activated once, and abort revokes it", async () => {
    const card = start();
    const abort = new AbortController();
    expect(store.createBoardAttempt({ ...card }, "chat", birthId, abort.signal)).toBeUndefined();
    expect(store.createBoardAttempt(card, "chat", "other-birth", abort.signal)).toBeUndefined();
    const attempt = store.createBoardAttempt(card, "chat", birthId, abort.signal)!;
    const comment = { kind: "comment", text: "note" } as const;
    expect(store.applyBoardAction(attempt, comment)).toBeNull();
    await withTaskBoardAttempt(attempt, "chat", birthId, async () => {
      expect(store.applyBoardAction(attempt, comment)).not.toBeNull();
      abort.abort();
      expect(store.applyBoardAction(attempt, comment)).toBeNull();
    });
    expect(store.listBoardComments(card.id, () => true)).toHaveLength(1);
  });

  it("rejects a claim settled by another writer before mutating the lane", async () => {
    const card = start();
    const attempt = store.createBoardAttempt(card, "chat", birthId, new AbortController().signal)!;
    const other = open();
    try {
      await withTaskBoardAttempt(attempt, "chat", birthId, async () => {
        other.markCompleted(card.id);
        expect(store.applyBoardAction(attempt, { kind: "block", text: "waiting" })).toBeNull();
      });
      expect(store.listBoardComments(card.id, () => true)).toEqual([]);
      expect(store.boardCards().find(row => row.task.id === card.id)?.lane).toBe("done");
    } finally { other.close(); }
  });

  it("rolls back the lane if a benign database error prevents appending a comment", async () => {
    const card = start();
    const attempt = store.createBoardAttempt(card, "chat", birthId, new AbortController().signal)!;
    const writer = new Database(dbFile);
    try {
      writer.exec(`CREATE TRIGGER reject_test_comment BEFORE INSERT ON task_board_comments
        BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END`);
      await withTaskBoardAttempt(attempt, "chat", birthId, async () => {
        expect(store.applyBoardAction(attempt, { kind: "review", text: "check" })).toBeNull();
      });
      expect(store.boardCards().find(row => row.task.id === card.id)?.lane).toBe("doing");
      expect(store.listBoardComments(card.id, () => true)).toEqual([]);
    } finally { writer.close(); }
  });

  it("keeps operator and agent authors separate and rolls back quota trimming on append failure", async () => {
    const card = start();
    const allow = () => true;
    const target = store.boardTarget(card.id, allow)!;
    for (let i = 0; i < BOARD_COMMENTS_KEPT_PER_TASK - 1; i++) {
      expect(store.appendBoardComment(target, `human ${i}`, allow)).toMatchObject({ author: "person", kind: "comment" });
    }
    const attempt = store.createBoardAttempt(card, "chat", birthId, new AbortController().signal)!;
    await withTaskBoardAttempt(attempt, "chat", birthId, async () => {
      expect(store.applyBoardAction(attempt, { kind: "comment", text: "agent comment" })).toMatchObject({ author: "agent" });
    });
    const connection = new Database(dbFile);
    try {
      expect(connection.prepare("SELECT kind FROM task_board_comments ORDER BY id LIMIT 1").get())
        .toEqual({ kind: "person_comment" });
      connection.exec(`CREATE TRIGGER reject_human_comment BEFORE INSERT ON task_board_comments
        WHEN NEW.kind = 'person_comment' BEGIN SELECT RAISE(ABORT, 'fixture append refusal'); END`);
      expect(() => store.appendBoardComment(target, "rejected", allow)).toThrow("fixture append refusal");
      const comments = store.listBoardComments(card.id, allow, BOARD_COMMENTS_KEPT_PER_TASK);
      expect(comments).toHaveLength(BOARD_COMMENTS_KEPT_PER_TASK);
      expect(comments?.at(-1)).toMatchObject({ author: "person", text: "human 0" });
      expect(comments?.[0]).toMatchObject({ author: "agent", text: "agent comment" });
    } finally { connection.close(); }
  });

  it("omits a claim when the session is incognito", () => {
    incognito = true;
    const card = start();
    expect(store.createBoardAttempt(card, "chat", birthId, new AbortController().signal)).toBeUndefined();
    expect(store.listBoardComments(card.id, () => true)).toBeNull();
  });
});

describe("validateBoardComment", () => {
  it("trims, and refuses empty, non-string and overlong text", () => {
    expect(validateBoardComment("  hello  ")).toEqual({ text: "hello" });
    expect(validateBoardComment("   ")).toEqual({ error: "text must not be empty" });
    expect(validateBoardComment(3)).toEqual({ error: "text must be a string" });
    expect(validateBoardComment("x".repeat(BOARD_COMMENT_MAX_LENGTH + 1))).toHaveProperty("error");
    expect(validateBoardComment("x".repeat(BOARD_COMMENT_MAX_LENGTH))).toHaveProperty("text");
  });
});
