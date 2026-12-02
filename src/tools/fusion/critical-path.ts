/** Dependency-chain work, total worker work and estimated unused local slot
 * time over the observed dispatch window (ATO-1586). */
import { formatEstimateMs } from "./worker-fit.js";
import { rerunWorkMs, type WorkerTaskResult } from "./worker-result.js";

export type PathTask = Pick<WorkerTaskResult, "id" | "durationMs" | "queueWaitMs" | "queuedMs" | "heldMs" | typeof rerunWorkMs>;

/** The time a task spent working: its duration less provider queue and held checks. */
export function workMs(task: PathTask): number {
  if (task[rerunWorkMs] !== undefined) return task[rerunWorkMs];
  // Scheduler admission precedes durationMs. A never-served worker records the
  // whole duration as queuedMs; older rows only have the first-token wait.
  const queued = task.queuedMs ?? (task.queueWaitMs === null ? task.durationMs : task.queueWaitMs ?? 0);
  return Math.max(0, task.durationMs - Math.max(0, queued) - Math.max(0, task.heldMs ?? 0));
}

export interface CriticalPath {
  /** Task ids along the chain, first provider first. */
  path: string[];
  ms: number;
}

/**
 * The longest chain through `dependencies` (task → the tasks it waits
 * for). A dependency on a task that did not run is ignored; a cycle is
 * cut where it closes, so the walk always ends.
 */
export function criticalPath(
  tasks: readonly PathTask[],
  dependencies: ReadonlyMap<string, readonly string[]>,
): CriticalPath {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const memo = new Map<string, CriticalPath>();
  const visiting = new Set<string>();
  const longestEndingAt = (id: string): CriticalPath => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    const task = byId.get(id);
    if (task === undefined) return { path: [], ms: 0 };
    visiting.add(id);
    let best: CriticalPath = { path: [], ms: 0 };
    for (const dep of dependencies.get(id) ?? []) {
      if (visiting.has(dep) || !byId.has(dep)) continue;
      const before = longestEndingAt(dep);
      if (before.ms > best.ms || best.path.length === 0) best = before;
    }
    visiting.delete(id);
    const own = { path: [...best.path, id], ms: best.ms + workMs(task) };
    memo.set(id, own);
    return own;
  };
  let best: CriticalPath = { path: [], ms: 0 };
  for (const task of tasks) {
    const chain = longestEndingAt(task.id);
    if (chain.ms > best.ms || best.path.length === 0) best = chain;
  }
  return best;
}

export interface FanoutPathReport {
  critical: CriticalPath;
  totalWorkMs: number;
  /** Omitted from the result when placement or capacity is unknown. */
  idleLocalSlotMs: number | null;
}

export function fanoutPathReport(input: {
  tasks: readonly PathTask[];
  dependencies: ReadonlyMap<string, readonly string[]>;
  /** Wall time of the whole fan-out. */
  wallMs: number;
  /** Local slots the fan-out used at once; `null` on a cloud-only fan-out. */
  localSlots: number | null;
  /** Which tasks ran on the local leg. */
  isLocal: (taskId: string) => boolean;
}): FanoutPathReport {
  const critical = criticalPath(input.tasks, input.dependencies);
  const totalWorkMs = input.tasks.reduce((sum, t) => sum + workMs(t), 0);
  const local = input.tasks.filter((t) => input.isLocal(t.id));
  const capacityMs = input.localSlots === null ? NaN : input.localSlots * input.wallMs;
  const localWorkMs = local.reduce((sum, task) => sum + workMs(task), 0);
  const idleLocalSlotMs = local.length > 0 && input.localSlots !== null && Number.isSafeInteger(input.localSlots) &&
    input.localSlots > 0 && Number.isFinite(capacityMs) && capacityMs >= localWorkMs
    ? capacityMs - localWorkMs : null;
  return { critical, totalWorkMs, idleLocalSlotMs };
}

/**
 * `\n\ncritical path 14m (tasks a → c → f), total work 31m, idle local
 * slot 6m`, or `""` when no task ran.
 */
export function renderPathLine(report: FanoutPathReport): string {
  if (report.critical.path.length === 0) return "";
  const idle =
    report.idleLocalSlotMs === null
      ? ""
      : `, idle local slot ${formatEstimateMs(report.idleLocalSlotMs)}`;
  return `\n\nCritical path ${formatEstimateMs(report.critical.ms)} (tasks ${report.critical.path.join(" → ")}), total work ${formatEstimateMs(report.totalWorkMs)}${idle}.`;
}

/** One graph node per dispatched attempt; subsequent reports and stored rows
 * may replace an earlier attempt or aggregate a whole split into its parent. */
export class FanoutPathTracker {
  private readonly attempts: PathTask[] = [];
  private readonly labels = new Map<string, string>();
  private readonly predecessors = new Map<string, readonly string[]>();
  private readonly latest = new Map<string, readonly string[]>();
  private readonly local = new Set<string>();
  private readonly taskDeps: Map<string, readonly string[]>;
  private firstStart = Infinity;
  private lastEnd = -Infinity;
  private mixedPlacement = false;

  constructor(dependencies: ReadonlyMap<string, readonly string[]>) {
    this.taskDeps = new Map(dependencies);
  }

  record(rows: readonly (PathTask & Pick<WorkerTaskResult, "error" | "escalationRerun">)[], start: number, end: number, isLocal: (id: string) => boolean): void {
    // All tasks in this wave were dispatched against the same earlier graph.
    const completed = new Map<string, readonly string[]>();
    for (const row of rows) {
      if (row.error?.startsWith("not started:")) continue;
      const key = String(this.attempts.length);
      const deps = [row.id, ...(this.taskDeps.get(row.id) ?? [])];
      this.predecessors.set(key, deps.flatMap(id => this.latest.get(id) ?? []));
      this.attempts.push({ id: key, durationMs: workMs(row) });
      this.labels.set(key, row.id);
      if (isLocal(row.id)) this.local.add(key);
      // The row spans the original and the replacement; their separate busy
      // times cannot be attributed to a single provider.
      if (row.escalationRerun !== undefined) this.mixedPlacement = true;
      completed.set(row.id, [key]);
      this.firstStart = Math.min(this.firstStart, start);
      this.lastEnd = Math.max(this.lastEnd, end);
    }
    for (const [id, keys] of completed) this.latest.set(id, keys);
  }

  /** Children start after the proposing parent. Once joined, downstream tasks
   * wait for all observed leaves, without charging the synthetic parent again. */
  split(parent: string, children: readonly string[], dependencies: ReadonlyMap<string, readonly string[]>): () => void {
    for (const child of children) this.taskDeps.set(child, [parent, ...(dependencies.get(child) ?? [])]);
    return () => {
      const completed = children.flatMap(child => this.latest.get(child) ?? []);
      if (completed.length > 0) this.latest.set(parent, completed);
    };
  }

  report(localSlots: number | null): FanoutPathReport {
    const report = fanoutPathReport({
      tasks: this.attempts, dependencies: this.predecessors, wallMs: this.lastEnd - this.firstStart,
      localSlots: this.mixedPlacement ? null : localSlots, isLocal: key => this.local.has(key),
    });
    report.critical.path = report.critical.path.map(key => this.labels.get(key)!);
    return report;
  }
}
