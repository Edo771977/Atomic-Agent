import type Database from "better-sqlite3";
import { BOARD_NOTE_MAX_BYTES, BOARD_NOTE_MAX_LENGTH, isBoardNote } from "./task-board-lanes.js";
import type { BoardTarget } from "./task-board.js";

export const BOARD_COMMENT_MAX_LENGTH = BOARD_NOTE_MAX_LENGTH;
export const BOARD_COMMENTS_KEPT_PER_TASK = 200;
export const BOARD_COMMENTS_TOTAL_LIMIT = 12_000;
export type BoardCommentKind = "comment" | "review" | "block" | "fuse";
export type BoardCommentAuthor = "agent" | "person" | "system";

const PERSON_COMMENT = "person_comment";
const SYSTEM_FUSE = "system_fuse";

export interface BoardComment {
  id: number;
  taskId: string;
  author: BoardCommentAuthor;
  kind: BoardCommentKind;
  text: string;
  createdAt: number;
}

export interface BoardCommentInput {
  kind: BoardCommentKind;
  text: string;
}

export function validateBoardComment(raw: unknown): { text: string } | { error: string } {
  if (typeof raw !== "string") return { error: "text must be a string" };
  const text = raw.trim();
  if (!text.length) return { error: "text must not be empty" };
  if (!isBoardNote(text)) return { error: `text must be plain text of at most ${BOARD_COMMENT_MAX_LENGTH} characters` };
  return { text };
}

const scoped = "task_id = @taskId AND task_created_at = @taskCreatedAt AND session_id = @sessionId AND session_birth = @birthId";

export class TaskBoardComments {
  readonly unavailable: string | null;
  private readonly statements?: {
    insert: Database.Statement;
    list: Database.Statement;
    trim: Database.Statement;
    full: Database.Statement;
  };

  constructor(db: Database.Database, create: boolean) {
    try {
      const prepare = () => ({
        insert: db.prepare(`
          INSERT INTO task_board_comments (task_id, task_created_at, session_id, session_birth, kind, text, created_at)
          VALUES (@taskId, @taskCreatedAt, @sessionId, @birthId, @kind, @text, @now)
        `),
        list: db.prepare(`
          SELECT id, kind, created_at AS createdAt,
            CASE WHEN length(CAST(text AS BLOB)) <= ${BOARD_NOTE_MAX_BYTES} THEN text END AS text
          FROM task_board_comments WHERE ${scoped} ORDER BY id DESC LIMIT @limit
        `),
        trim: db.prepare(`
          DELETE FROM task_board_comments WHERE ${scoped} AND id IN (
            SELECT id FROM task_board_comments WHERE ${scoped} ORDER BY id DESC LIMIT -1 OFFSET ${BOARD_COMMENTS_KEPT_PER_TASK - 1}
          )
        `),
        full: db.prepare(`SELECT 1 FROM task_board_comments LIMIT 1 OFFSET ${BOARD_COMMENTS_TOTAL_LIMIT - 1}`),
      });
      const schema = db.prepare(`
        SELECT COUNT(*) AS count FROM sqlite_schema WHERE name IN
          ('task_board_comments', 'task_board_comments_subject',
           'task_board_comments_task_deleted', 'task_board_comments_task_rebound')
      `).get() as { count: number };
      this.unavailable = null;
      if (schema.count !== 4 && !create) return;
      this.statements = schema.count === 4 ? prepare() : db.transaction(() => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS task_board_comments (
            id INTEGER PRIMARY KEY,
            task_id TEXT NOT NULL, task_created_at INTEGER NOT NULL,
            session_id TEXT NOT NULL, session_birth TEXT NOT NULL,
            kind TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL
          );
          CREATE INDEX IF NOT EXISTS task_board_comments_subject ON task_board_comments
            (task_id, task_created_at, session_id, session_birth, id);
          CREATE TRIGGER IF NOT EXISTS task_board_comments_task_deleted
          AFTER DELETE ON tasks BEGIN DELETE FROM task_board_comments WHERE task_id = OLD.id; END;
          CREATE TRIGGER IF NOT EXISTS task_board_comments_task_rebound
          AFTER UPDATE OF session_id ON tasks WHEN OLD.session_id IS NOT NEW.session_id
          BEGIN DELETE FROM task_board_comments WHERE task_id = OLD.id; END;
        `);
        return prepare();
      }).immediate();
    } catch (error) {
      this.unavailable = error instanceof Error ? error.message : String(error);
    }
  }

  /** Requires the same transaction that checks the claim and changes the lane. */
  add(target: BoardTarget, input: BoardCommentInput, now: number): BoardComment {
    return this.insert(target, input, "agent", now);
  }

  /** Requires the same transaction that verifies the authenticated card target. */
  addOperator(target: BoardTarget, text: string, now: number): BoardComment {
    return this.insert(target, { kind: "comment", text }, "person", now);
  }

  addFuse(target: BoardTarget, text: string, now: number): BoardComment {
    return this.insert(target, { kind: "fuse", text }, "system", now);
  }

  private insert(target: BoardTarget, input: BoardCommentInput, author: BoardCommentAuthor, now: number): BoardComment {
    const statements = this.statements;
    if (!statements) throw new Error("task board comments unavailable");
    statements.trim.run(target);
    if (statements.full.get() !== undefined) throw new Error("task board comments quota exhausted");
    // The W27.2a reader ignores unknown kinds, preserving attribution even on an already-open writer.
    const kind = author === "person" ? PERSON_COMMENT : author === "system" ? SYSTEM_FUSE : input.kind;
    const id = Number(statements.insert.run({ ...target, kind, text: input.text, now }).lastInsertRowid);
    return { id, taskId: target.taskId, author, ...input, createdAt: now };
  }

  list(target: BoardTarget, limit = 50): BoardComment[] {
    if (!Number.isSafeInteger(limit) || limit < 1) return [];
    const rows = this.statements?.list.all({ ...target, limit: Math.min(limit, BOARD_COMMENTS_KEPT_PER_TASK) }) as
      ReadonlyArray<{id: number; kind: unknown; text: unknown; createdAt: number}> | undefined;
    return (rows ?? []).flatMap<BoardComment>(row => {
      const { id, kind, text, createdAt } = row;
      if (!isBoardNote(text) || !text.length) return [];
      if (kind === SYSTEM_FUSE) return [{ id, taskId: target.taskId, author: "system", kind: "fuse", text, createdAt }];
      if (kind === PERSON_COMMENT) return [{ id, taskId: target.taskId, author: "person", kind: "comment", text, createdAt }];
      if (kind !== "review" && kind !== "block" && kind !== "comment") return [];
      return [{ id, taskId: target.taskId, author: "agent", kind, text, createdAt }];
    });
  }
}
