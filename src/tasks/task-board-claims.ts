import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";

/** Nonces are stored with the winning queue transition, independently of the run log. */
export class TaskBoardClaims {
  private readonly insert?: Database.Statement;
  private readonly match?: Database.Statement;

  constructor(db: Database.Database) {
    try {
      const prepare = () => ({
        insert: db.prepare("INSERT INTO task_board_claims (task_id, run_id) VALUES (?, ?)"),
        match: db.prepare("SELECT 1 FROM task_board_claims WHERE task_id = ? AND run_id = ?"),
      });
      const schema = db.prepare(`
        SELECT COUNT(*) AS count FROM sqlite_schema
        WHERE (type = 'table' AND name = 'task_board_claims')
           OR (type = 'trigger' AND name IN ('task_board_claim_finished', 'task_board_claim_deleted'))
      `).get() as { count: number };
      const statements = schema.count === 3 ? prepare() : db.transaction(() => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS task_board_claims (
            task_id TEXT PRIMARY KEY NOT NULL, run_id TEXT NOT NULL
          );
          CREATE TRIGGER IF NOT EXISTS task_board_claim_finished
          AFTER UPDATE OF status ON tasks WHEN OLD.status IS NOT NEW.status
          BEGIN DELETE FROM task_board_claims WHERE task_id = OLD.id; END;
          CREATE TRIGGER IF NOT EXISTS task_board_claim_deleted
          AFTER DELETE ON tasks
          BEGIN DELETE FROM task_board_claims WHERE task_id = OLD.id; END;
        `);
        return prepare();
      }).immediate();
      this.insert = statements.insert;
      this.match = statements.match;
    } catch { /* the queue remains available without board authority */ }
  }

  get available(): boolean { return this.insert !== undefined; }

  /** Requires the same transaction that changed the task to running. */
  record(taskId: string): string | undefined {
    if (!this.insert) return undefined;
    const runId = randomUUID();
    try { this.insert.run(taskId, runId); return runId; }
    catch { return undefined; }
  }

  isCurrent(taskId: string, runId: string): boolean {
    try { return this.match?.get(taskId, runId) !== undefined; }
    catch { return false; }
  }
}
