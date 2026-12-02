import type Database from "better-sqlite3";
import type { BoardTarget } from "./task-board.js";

export const BOARD_FAILURE_FUSE_RUNS = 3;

export const TASK_BOARD_LIFECYCLE_SCHEMA = `
CREATE TABLE IF NOT EXISTS task_board_lifecycle (
  task_id TEXT PRIMARY KEY NOT NULL,
  task_created_at INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  birth_id TEXT NOT NULL,
  streak INTEGER NOT NULL CHECK (streak BETWEEN 0 AND 3)
);
CREATE TABLE IF NOT EXISTS task_board_block_intents (
  task_id TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL
);
DROP TRIGGER IF EXISTS task_board_claim_guard;
CREATE TRIGGER task_board_claim_guard
BEFORE UPDATE OF status ON tasks
WHEN NEW.status = 'running' AND OLD.status != 'running'
 AND (
   EXISTS (SELECT 1 FROM task_board_execution WHERE task_id = OLD.id)
   OR EXISTS (SELECT 1 FROM task_board_lifecycle WHERE task_id = OLD.id)
 )
 AND NOT EXISTS (
   SELECT 1 FROM task_board_claim_tickets
   WHERE task_id = OLD.id AND started_at = NEW.started_at AND attempts = NEW.attempts
 )
BEGIN
  SELECT RAISE(ABORT, 'task board lifecycle requires the current writer')
    WHERE EXISTS (SELECT 1 FROM task_board_lifecycle WHERE task_id = OLD.id);
  SELECT RAISE(IGNORE);
END;
CREATE TRIGGER IF NOT EXISTS task_board_lifecycle_transition
AFTER UPDATE OF status ON tasks
WHEN NEW.status IS NOT OLD.status AND (
  OLD.status IN ('running', 'paused') OR NEW.status IN ('cancelled', 'failed', 'blocked', 'completed')
)
BEGIN
  DELETE FROM task_board_block_intents WHERE task_id = OLD.id;
  DELETE FROM task_board_lifecycle WHERE task_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS task_board_lifecycle_deleted
AFTER DELETE ON tasks
BEGIN
  DELETE FROM task_board_block_intents WHERE task_id = OLD.id;
  DELETE FROM task_board_lifecycle WHERE task_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS task_board_lifecycle_rebound
AFTER UPDATE OF session_id ON tasks WHEN NEW.session_id IS NOT OLD.session_id
BEGIN
  DELETE FROM task_board_block_intents WHERE task_id = OLD.id;
  DELETE FROM task_board_lifecycle WHERE task_id = OLD.id;
END;
`;

export class TaskBoardLifecycle {
  private readonly present: Database.Statement;
  private readonly readStreak: Database.Statement;
  private readonly insertStreak: Database.Statement;
  private readonly setIntent: Database.Statement;
  private readonly clearIntent: Database.Statement;
  private readonly matchIntent: Database.Statement;

  constructor(db: Database.Database) {
    const triggers = db.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'trigger'
      AND name IN ('task_board_lifecycle_transition', 'task_board_lifecycle_deleted', 'task_board_lifecycle_rebound')
    `).get() as { count: number };
    if (triggers.count !== 3) throw new Error("tasks.sqlite board lifecycle barrier unavailable");
    this.present = db.prepare("SELECT 1 FROM task_board_lifecycle WHERE task_id = ?");
    this.readStreak = db.prepare(`
      SELECT streak FROM task_board_lifecycle WHERE task_id = @taskId AND task_created_at = @taskCreatedAt
        AND session_id = @sessionId AND birth_id = @birthId
    `);
    this.insertStreak = db.prepare(`
      INSERT INTO task_board_lifecycle (task_id, task_created_at, session_id, birth_id, streak)
      VALUES (@taskId, @taskCreatedAt, @sessionId, @birthId, @streak)
    `);
    this.setIntent = db.prepare(`
      INSERT INTO task_board_block_intents (task_id, run_id) VALUES (?, ?)
      ON CONFLICT(task_id) DO UPDATE SET run_id = excluded.run_id
    `);
    this.clearIntent = db.prepare("DELETE FROM task_board_block_intents WHERE task_id = ? AND run_id = ?");
    this.matchIntent = db.prepare("SELECT 1 FROM task_board_block_intents WHERE task_id = ? AND run_id = ?");
  }

  fenced(id: string): boolean {
    return this.present.get(id) !== undefined;
  }

  failedRuns(target: BoardTarget): number {
    return (this.readStreak.get(target) as { streak: number } | undefined)?.streak ?? 0;
  }

  /** After the scheduling transition cleared the previous attempt's state. */
  saveOutcome(target: BoardTarget, streak: number): void {
    this.insertStreak.run({ ...target, streak });
  }

  changeIntent(id: string, nonce: string, kind: "block" | "review"): void {
    (kind === "block" ? this.setIntent : this.clearIntent).run(id, nonce);
  }

  hasIntent(id: string, nonce: string): boolean {
    return this.matchIntent.get(id, nonce) !== undefined;
  }
}
