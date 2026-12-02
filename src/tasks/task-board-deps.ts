import type Database from "better-sqlite3";
import type { BoardTarget } from "./task-board.js";

/** Bounded work and storage for the per-card dependency graph. */
export const BOARD_DEPENDENCIES_MAX = 20;
export const BOARD_EXECUTION_CARD_LIMIT = 4_000;

/** Installed by task-schema in the same commit that records writer version 5. */
export const TASK_BOARD_EXECUTION_SCHEMA = `
CREATE TABLE IF NOT EXISTS task_board_execution (
  task_id TEXT PRIMARY KEY NOT NULL,
  task_created_at INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  birth_id TEXT NOT NULL,
  valid INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS task_board_deps (
  task_id TEXT NOT NULL,
  depends_on TEXT NOT NULL,
  depends_on_created_at INTEGER NOT NULL,
  valid INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (task_id, depends_on)
);
CREATE INDEX IF NOT EXISTS task_board_deps_predecessor ON task_board_deps (depends_on);
CREATE TABLE IF NOT EXISTS task_board_claim_tickets (
  task_id TEXT PRIMARY KEY NOT NULL,
  started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS task_board_claim_guard
BEFORE UPDATE OF status ON tasks
WHEN NEW.status = 'running' AND OLD.status != 'running'
 AND EXISTS (SELECT 1 FROM task_board_execution WHERE task_id = OLD.id)
 AND NOT EXISTS (
   SELECT 1 FROM task_board_claim_tickets
   WHERE task_id = OLD.id AND started_at = NEW.started_at AND attempts = NEW.attempts
 )
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS task_board_claim_consume
AFTER UPDATE OF status ON tasks WHEN NEW.status = 'running' AND OLD.status != 'running'
BEGIN DELETE FROM task_board_claim_tickets WHERE task_id = NEW.id; END;
CREATE TRIGGER IF NOT EXISTS task_board_execution_delete
AFTER DELETE ON tasks
BEGIN
  DELETE FROM task_board_claim_tickets WHERE task_id = OLD.id;
  UPDATE task_board_deps SET valid = 0 WHERE depends_on = OLD.id;
  DELETE FROM task_board_deps WHERE task_id = OLD.id;
  DELETE FROM task_board_execution WHERE task_id = OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS task_board_execution_rebind
AFTER UPDATE OF session_id ON tasks WHEN NEW.session_id IS NOT OLD.session_id
BEGIN
  UPDATE task_board_deps SET valid = 0 WHERE depends_on = OLD.id;
  UPDATE task_board_execution SET valid = 0 WHERE task_id = OLD.id;
END;
`;

/** In SQL selection, skip blocked cards before applying LIMIT. The claim rechecks inside its write transaction. */
export const BLOCKED_BOARD_TASK = `
  EXISTS (
    SELECT 1 FROM task_board_execution AS plan
    WHERE plan.task_id = tasks.id AND (
      plan.valid != 1 OR plan.session_id IS NOT tasks.session_id OR plan.task_created_at IS NOT tasks.created_at
      OR tasks.incognito != 0 OR plan.birth_id IS NOT board_session_birth(plan.session_id)
      OR NOT EXISTS (SELECT 1 FROM task_board_deps WHERE task_id = tasks.id)
      OR EXISTS (
        SELECT 1 FROM task_board_deps AS edge
        LEFT JOIN tasks AS prerequisite ON prerequisite.id = edge.depends_on
        WHERE edge.task_id = tasks.id AND (
          edge.valid != 1 OR prerequisite.id IS NULL OR prerequisite.created_at IS NOT edge.depends_on_created_at
          OR prerequisite.session_id IS NOT tasks.session_id OR prerequisite.incognito != 0
          OR prerequisite.recurring != 0 OR prerequisite.status != 'completed'
        )
      )
    )
  )
`;

export type BoardDependency = { id: string; createdAt: number };

export class TaskBoardDeps {
  private readonly getTarget: Database.Statement;
  private readonly getEdges: Database.Statement;
  private readonly getGraph: Database.Statement;
  private readonly upsertPlan: Database.Statement;
  private readonly addEdge: Database.Statement;
  private readonly clearPlan: Database.Statement;
  private readonly clearEdges: Database.Statement;
  private readonly full: Database.Statement;
  private readonly blocked: Database.Statement;
  private readonly addTicket: Database.Statement;
  private readonly clearTicket: Database.Statement;

  constructor(db: Database.Database) {
    const guard = db.prepare(`
      SELECT COUNT(*) AS count FROM sqlite_schema WHERE type = 'trigger'
        AND name IN ('task_board_claim_guard', 'task_board_claim_consume',
          'task_board_execution_delete', 'task_board_execution_rebind')
    `).get() as { count: number };
    if (guard.count !== 4) throw new Error("tasks.sqlite execution barrier unavailable");
    this.getTarget = db.prepare(`
      SELECT task_id AS taskId, task_created_at AS taskCreatedAt,
             session_id AS sessionId, birth_id AS birthId
      FROM task_board_execution WHERE task_id = ?
    `);
    this.getEdges = db.prepare(`
      SELECT depends_on AS id, depends_on_created_at AS createdAt, valid FROM task_board_deps
      WHERE task_id = ? ORDER BY depends_on
    `);
    this.getGraph = db.prepare("SELECT task_id, depends_on FROM task_board_deps");
    this.upsertPlan = db.prepare(`
      INSERT INTO task_board_execution (task_id, task_created_at, session_id, birth_id)
      VALUES (@taskId, @taskCreatedAt, @sessionId, @birthId)
      ON CONFLICT(task_id) DO UPDATE SET task_created_at = excluded.task_created_at,
        session_id = excluded.session_id, birth_id = excluded.birth_id, valid = 1
    `);
    this.addEdge = db.prepare("INSERT INTO task_board_deps (task_id, depends_on, depends_on_created_at) VALUES (?, ?, ?)");
    this.clearPlan = db.prepare("DELETE FROM task_board_execution WHERE task_id = ?");
    this.clearEdges = db.prepare("DELETE FROM task_board_deps WHERE task_id = ?");
    this.full = db.prepare(`SELECT 1 FROM task_board_execution LIMIT 1 OFFSET ${BOARD_EXECUTION_CARD_LIMIT - 1}`);
    this.blocked = db.prepare(`SELECT ${BLOCKED_BOARD_TASK} AS blocked FROM tasks WHERE id = ?`);
    this.addTicket = db.prepare("INSERT INTO task_board_claim_tickets VALUES (?, ?, ?)");
    this.clearTicket = db.prepare("DELETE FROM task_board_claim_tickets WHERE task_id = ?");
  }

  target(id: string): BoardTarget | null {
    return this.getTarget.get(id) as BoardTarget | undefined ?? null;
  }

  edges(id: string): Array<BoardDependency & { valid: number }> {
    return this.getEdges.all(id) as Array<BoardDependency & { valid: number }>;
  }

  graph(): Map<string, string[]> {
    const graph = new Map<string, string[]>();
    for (const { task_id, depends_on } of this.getGraph.iterate() as Iterable<{ task_id: string; depends_on: string }>) {
      const row = graph.get(task_id);
      if (row === undefined) graph.set(task_id, [depends_on]);
      else row.push(depends_on);
    }
    return graph;
  }

  /** Requires an immediate write transaction and an authorized, idle target. */
  replace(target: BoardTarget, dependencies: readonly BoardDependency[]): void {
    if (dependencies.length > 0 && this.target(target.taskId) === null && this.full.get()) {
      throw new BoardDependencyError("task board dependency capacity reached");
    }
    this.clearEdges.run(target.taskId);
    if (dependencies.length === 0) {
      this.clearPlan.run(target.taskId);
      return;
    }
    this.upsertPlan.run(target);
    for (const dep of dependencies) this.addEdge.run(target.taskId, dep.id, dep.createdAt);
  }

  ready(id: string): boolean {
    return (this.blocked.get(id) as { blocked: number } | undefined)?.blocked === 0;
  }

  /** Ticket is visible to the SQLite trigger only while the new writer holds the lock. */
  claim<T>(taskId: string, startedAt: number, attempts: number, transition: () => T): T {
    this.addTicket.run(taskId, startedAt, attempts);
    try { return transition(); }
    finally { this.clearTicket.run(taskId); }
  }
}

export class BoardDependencyError extends Error {}

/** Validate an entire replacement before mutating any edge. */
export function checkDependencies(
  taskId: string,
  raw: unknown,
  exists: (id: string) => boolean,
  edges: ReadonlyMap<string, readonly string[]>,
): { dependsOn: string[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length > BOARD_DEPENDENCIES_MAX ||
      raw.some((id) => typeof id !== "string" || id.length > 128 || id.trim() === "")) {
    return { error: `dependsOn must be a list of at most ${BOARD_DEPENDENCIES_MAX} task ids` };
  }
  const ids = [...new Set((raw as string[]).map((id) => id.trim()))].sort();
  if (ids.includes(taskId)) return { error: "a card cannot wait on itself" };
  if (ids.some(id => !exists(id))) return { error: "dependency unavailable for this card" };
  const seen = new Set<string>();
  const stack = [...ids];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (next === taskId) return { error: "that would make the cards wait on each other" };
    if (seen.has(next)) continue;
    seen.add(next);
    for (const dep of edges.get(next) ?? []) stack.push(dep);
  }
  return { dependsOn: ids };
}
