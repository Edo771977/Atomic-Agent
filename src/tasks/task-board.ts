import type Database from "better-sqlite3";

import {
  BOARD_ASSIGNEE_PATTERN,
  BOARD_NOTE_MAX_BYTES,
  isBoardLane,
  isBoardNote,
  type BoardEntry,
  type BoardPatch,
} from "./task-board-lanes.js";

export const BOARD_CARD_LIMIT = 100;
export const BOARD_ENTRY_LIMIT = 4_000;

/** The task and the ordinary session birth that can read or change its metadata. */
export interface BoardTarget {
  taskId: string;
  taskCreatedAt: number;
  sessionId: string;
  birthId: string;
}

export class BoardCapacityError extends Error {
  constructor() {
    super("task board has reached its stored-card limit");
    this.name = "BoardCapacityError";
  }
}

interface BoardRow {
  task_id: string;
  lane: unknown;
  lane_set_at: unknown;
  note: unknown;
  assignee: unknown;
  updated_at: unknown;
}

/**
 * Passive task metadata in tasks.sqlite. Task deletion or reassignment removes
 * its row in the same SQL transaction, including for a previous writer that
 * does not open the board. An unavailable board leaves the queue usable.
 */
export class TaskBoard {
  readonly unavailable: string | null;
  private readonly getStmt?: Database.Statement;
  private readonly upsertStmt?: Database.Statement;
  private readonly deleteStmt?: Database.Statement;
  private readonly fullStmt?: Database.Statement;
  private readonly presentStmt?: Database.Statement;

  constructor(db: Database.Database) {
    try {
      const ensureSchema = () => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS task_board (
            task_id         TEXT PRIMARY KEY NOT NULL,
            task_created_at INTEGER NOT NULL,
            session_id      TEXT NOT NULL,
            session_birth   TEXT NOT NULL,
            lane            TEXT,
            lane_set_at     INTEGER,
            note            TEXT,
            assignee        TEXT,
            updated_at      INTEGER NOT NULL
          );
          CREATE TRIGGER IF NOT EXISTS task_board_task_deleted
          AFTER DELETE ON tasks BEGIN
            DELETE FROM task_board WHERE task_id = OLD.id;
          END;
          CREATE TRIGGER IF NOT EXISTS task_board_task_rebound
          AFTER UPDATE OF session_id ON tasks
          WHEN OLD.session_id IS NOT NEW.session_id
          BEGIN
            DELETE FROM task_board WHERE task_id = OLD.id;
          END;
        `);
      };
      const prepare = () => ({
        get: db.prepare(`
          SELECT task_id, lane, lane_set_at,
            CASE WHEN length(CAST(note AS BLOB)) <= ${BOARD_NOTE_MAX_BYTES} THEN note END AS note,
            CASE WHEN length(CAST(assignee AS BLOB)) <= 64 THEN assignee END AS assignee,
            updated_at
          FROM task_board
          WHERE task_id = @taskId AND task_created_at = @taskCreatedAt
            AND session_id = @sessionId AND session_birth = @birthId
        `),
        upsert: db.prepare(`
          INSERT INTO task_board (task_id, task_created_at, session_id, session_birth, lane, lane_set_at, note, assignee, updated_at)
          VALUES (@taskId, @taskCreatedAt, @sessionId, @birthId, @lane, @laneSetAt, @note, @assignee, @now)
          ON CONFLICT(task_id) DO UPDATE SET
            task_created_at = excluded.task_created_at,
            session_id = excluded.session_id, session_birth = excluded.session_birth,
            lane = excluded.lane, lane_set_at = excluded.lane_set_at, note = excluded.note,
            assignee = excluded.assignee, updated_at = excluded.updated_at
        `),
        del: db.prepare(`DELETE FROM task_board WHERE task_id = @taskId`),
        full: db.prepare(`SELECT 1 FROM task_board LIMIT 1 OFFSET ${BOARD_ENTRY_LIMIT - 1}`),
        present: db.prepare(`SELECT 1 FROM task_board WHERE task_id = ?`),
      });
      const schema = db.prepare(`
        SELECT COUNT(*) AS count FROM sqlite_schema
        WHERE (type = 'table' AND name = 'task_board')
           OR (type = 'trigger' AND name IN ('task_board_task_deleted', 'task_board_task_rebound'))
      `).get() as { count: number };
      // A current queue must still open under another writer's lock.
      const statements = schema.count === 3 ? prepare() : db.transaction(() => {
        ensureSchema();
        return prepare();
      }).immediate();
      this.getStmt = statements.get;
      this.upsertStmt = statements.upsert;
      this.deleteStmt = statements.del;
      this.fullStmt = statements.full;
      this.presentStmt = statements.present;
      this.unavailable = null;
    } catch (error) {
      this.unavailable = error instanceof Error ? error.message : String(error);
    }
  }

  get(target: BoardTarget): BoardEntry | null {
    const row = this.getStmt?.get(target) as BoardRow | undefined;
    if (!row || typeof row.updated_at !== "number" || !Number.isSafeInteger(row.updated_at)) return null;
    const lane = isBoardLane(row.lane) ? row.lane : null;
    return {
      taskId: row.task_id,
      lane,
      laneSetAt: lane !== null && typeof row.lane_set_at === "number" && Number.isSafeInteger(row.lane_set_at)
        ? row.lane_set_at : null,
      note: isBoardNote(row.note) ? row.note : null,
      assignee: typeof row.assignee === "string" && BOARD_ASSIGNEE_PATTERN.test(row.assignee) ? row.assignee : null,
      updatedAt: row.updated_at,
    };
  }

  /** Called inside TaskStore's immediate transaction, after authority is rechecked. */
  set(target: BoardTarget, patch: BoardPatch, now: number): BoardEntry | null {
    if (!this.upsertStmt || !this.deleteStmt) return null;
    const before = this.get(target);
    if (patch.lane === undefined && patch.note === undefined && patch.assignee === undefined) return before;
    const lane = patch.lane === undefined ? before?.lane ?? null : patch.lane;
    const laneSetAt = patch.lane === undefined ? before?.laneSetAt ?? null : lane === null ? null : now;
    const note = patch.note === undefined ? before?.note ?? null : patch.note;
    const assignee = patch.assignee === undefined ? before?.assignee ?? null : patch.assignee;
    if (lane === null && note === null && assignee === null) {
      this.deleteStmt.run({ taskId: target.taskId });
      return null;
    }
    if (!this.presentStmt?.get(target.taskId) && this.fullStmt?.get()) throw new BoardCapacityError();
    this.upsertStmt.run({ ...target, lane, laneSetAt, note, assignee, now });
    return this.get(target);
  }
}
