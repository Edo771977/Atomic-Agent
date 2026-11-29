import type Database from "better-sqlite3";

function needsMigration(db: Database.Database): boolean {
  const columns = new Set((db.prepare("PRAGMA table_info(task_file_trigger_claims)").all() as Array<{ name: string }>).map(c => c.name));
  if (["file_hash", "task_id", "status"].some(name => !columns.has(name))) return true;
  const objects = db.prepare(`SELECT name FROM sqlite_schema WHERE name IN (
    'file_claim_age', 'file_claim_path', 'file_claim_task', 'delete_file_claim', 'cancel_file_claim'
  )`).all();
  return objects.length !== 5;
}

/** Only schema changes need an immediate writer; current databases open with reads. */
export function ensureFileTriggerSchema(db: Database.Database): void {
  if (!needsMigration(db)) return;
  db.transaction(() => {
    // Another opener may have migrated while we waited for the lock.
    if (!needsMigration(db)) return;
    db.exec(`CREATE TABLE IF NOT EXISTS task_file_trigger_claims (
      event_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL,
      file_hash TEXT, task_id TEXT, status TEXT NOT NULL DEFAULT 'delivered'
    )`);
    const columns = new Set((db.prepare("PRAGMA table_info(task_file_trigger_claims)").all() as Array<{ name: string }>).map(c => c.name));
    for (const name of ["file_hash", "task_id"]) {
      if (!columns.has(name)) db.exec(`ALTER TABLE task_file_trigger_claims ADD COLUMN ${name} TEXT`);
    }
    // The first version had no task association. Do not retain unpurgeable receipts.
    if (!columns.has("task_id")) db.exec("DELETE FROM task_file_trigger_claims");
    if (!columns.has("status")) {
      db.exec("ALTER TABLE task_file_trigger_claims ADD COLUMN status TEXT NOT NULL DEFAULT 'delivered'");
      db.exec("DROP TRIGGER IF EXISTS delete_file_claim; DROP TRIGGER IF EXISTS cancel_file_claim;");
    }
    db.exec(`CREATE INDEX IF NOT EXISTS file_claim_age ON task_file_trigger_claims(created_at);
      CREATE INDEX IF NOT EXISTS file_claim_path ON task_file_trigger_claims(file_hash);
      CREATE INDEX IF NOT EXISTS file_claim_task ON task_file_trigger_claims(task_id);
      CREATE TRIGGER IF NOT EXISTS delete_file_claim AFTER DELETE ON tasks BEGIN
        UPDATE task_file_trigger_claims SET status = 'cancelled', task_id = NULL WHERE task_id = OLD.id;
      END;
      CREATE TRIGGER IF NOT EXISTS cancel_file_claim AFTER UPDATE OF status ON tasks WHEN NEW.status = 'cancelled' BEGIN
        UPDATE task_file_trigger_claims SET status = 'cancelled' WHERE task_id = NEW.id;
      END;`);
  }).immediate();
}
