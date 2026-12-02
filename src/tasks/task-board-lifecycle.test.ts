import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Database } from "../native/load-better-sqlite3.js";
import { createEmptySessionState, sessionBirthId } from "../session/session-state.js";
import { withTaskBoardAttempt } from "./task-board-attempt.js";
import { TaskRunner, type TaskRunnerRuntime } from "./task-runner.js";
import { TaskStore } from "./task-store.js";

const failure = { category: "transport", message: "inert fixture failure" } as const;

describe("task board scheduling outcomes", () => {
  let dir: string;
  let dbFile: string;
  let store: TaskStore;
  const session = createEmptySessionState({ id: "board", workingDir: tmpdir() });
  const birthId = sessionBirthId(session);
  const allow = () => true;
  const open = () => new TaskStore({
    dbFile, boardAttemptsEnabled: true,
    boardSessionIdentity: () => ({ birthId, incognito: false }),
  });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "board-lifecycle-"));
    dbFile = join(dir, "tasks.sqlite");
    store = open();
  });
  afterEach(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const create = (recurring = false, maxAttempts = 10) => store.create({
    sessionId: session.id, userMessage: "fixture", origin: "cli", maxAttempts,
    ...(recurring ? { schedule: { kind: "interval", everyMs: 120_000 } as const } : {}),
  });

  type Outcome = "failed" | "reply" | "cancelled";
  type Action = "block" | "review";
  const runner = (outcome: Outcome, actions: readonly Action[] = [], after?: () => void) => {
    const runTurn: TaskRunnerRuntime["runTurn"] = async (value, _request, options) => {
      const attempt = options?.boardAttempt;
      expect(attempt).toBeDefined();
      return withTaskBoardAttempt(attempt, value.id, sessionBirthId(value), async () => {
        for (const kind of actions) {
          expect(store.applyBoardAction(attempt!, { kind, text: "fixture observation" })).toMatchObject({ kind });
        }
        after?.();
        return { session: value, reason: outcome, stepCount: 1 };
      });
    };
    return new TaskRunner({
      store, runtime: { runTurn }, sessionLoader: { load: () => session },
      defaultMaxSteps: 3, enabled: true, runOnCreate: false,
      backoff: { initialMs: 100, maxMs: 100 },
    });
  };

  it("holds an attested retry and ignores later HTTP presentation edits", async () => {
    const card = create();
    const result = await runner("failed", ["block"], () => {
      store.updateBoardCard(card.id, { lane: "review" });
    }).runOne(card.id);
    expect(result).toMatchObject({ status: "paused", attempts: 1 });
    expect(store.listPending()).toEqual([]);
    expect(store.listRuns(card.id)[0]?.outcome).toBe("retry");
    expect(store.boardCards()[0]?.lane).toBe("review");
    store.close(); store = open();
    expect(store.get(card.id)?.status).toBe("paused");
    store.updateBoardCard(card.id, { lane: "doing" });
    expect(store.get(card.id)?.status).toBe("paused");
    expect(store.resume(card.id)?.status).toBe("pending");
    expect((await runner("failed").runOne(card.id))?.status).toBe("pending");
  });

  it("does not hold for a visual block or after the same turn requests review", async () => {
    const visual = create(), withdrawn = create();
    expect((await runner("failed", [], () => {
      store.updateBoardCard(visual.id, { lane: "blocked" });
    }).runOne(visual.id))?.status).toBe("pending");
    expect((await runner("failed", ["block", "review"]).runOne(withdrawn.id))?.status).toBe("pending");
  });

  it("commits recurring completion, future firing and hold together, resetting the firing budget", async () => {
    const card = create(true);
    const result = await runner("reply", ["block"], () => {
      store.recordSpend(card.id, 0.1);
      store.recordElapsed(card.id, 42);
    }).runOne(card.id);
    expect(result).toMatchObject({ status: "paused", attempts: 0, spentUsd: null, elapsedMs: null });
    expect(result?.scheduledFor).toBeGreaterThan(Date.now());
    expect(store.listRuns(card.id)[0]?.outcome).toBe("completed");
    store.close(); store = open();
    expect(store.get(card.id)).toMatchObject({ status: "paused", scheduledFor: result?.scheduledFor });
    expect(() => store.requeueRecurring(card.id, Date.now())).toThrow("cannot requeueRecurring");
    expect(store.listDue(Date.now() + 1_000_000)).toEqual([]);
    expect((await runner("reply").runOne(card.id, undefined, { evenIfPaused: true }))?.status).toBe("paused");
    expect(store.listRuns(card.id).map(run => run.outcome)).toEqual(["completed", "completed"]);
    expect(store.resume(card.id)?.status).toBe("pending");
  });

  it("trips the third attested failure without relying on the best-effort history", async () => {
    const card = create();
    const errorRunner = runner("failed");
    for (let i = 0; i < 2; i++) {
      expect((await errorRunner.runOne(card.id))?.status).toBe("pending");
      const db = new Database(dbFile);
      try { db.prepare("DELETE FROM task_runs WHERE task_id = ?").run(card.id); }
      finally { db.close(); }
    }
    expect((await errorRunner.runOne(card.id))?.status).toBe("paused");
    expect(store.boardCards()[0]?.lane).toBe("blocked");
    expect(store.listBoardComments(card.id, allow)).toEqual([
      expect.objectContaining({ author: "system", kind: "fuse", text: "Stopped after 3 failed runs in a row." }),
    ]);
    expect((await errorRunner.runOne(card.id, undefined, { evenIfPaused: true }))?.status).toBe("paused");
    expect(store.listBoardComments(card.id, allow)).toHaveLength(1);
    expect(store.resume(card.id)?.status).toBe("pending");
    expect((await errorRunner.runOne(card.id))?.status).toBe("pending");
  });

  it("clears intent and streak on cancellation/interruption without overriding terminal failures", async () => {
    const terminal = create(false, 1);
    expect((await runner("failed", ["block"]).runOne(terminal.id))?.status).toBe("failed");
    const cancelled = create();
    expect((await runner("reply", ["block"], () => { store.cancel(cancelled.id); }).runOne(cancelled.id))?.status)
      .toBe("cancelled");
    const interrupted = create();
    expect((await runner("failed").runOne(interrupted.id))?.status).toBe("pending");
    const signal = new AbortController();
    expect((await runner("cancelled", ["block"], () => signal.abort()).runOne(interrupted.id, signal.signal))?.status)
      .toBe("pending");
    expect((await runner("failed").runOne(interrupted.id))?.status).toBe("pending");
    expect((await runner("failed").runOne(interrupted.id))?.status).toBe("pending");
    expect((await runner("failed").runOne(interrupted.id))?.status).toBe("paused");
  });

  it("rolls back before retry commit and does not transfer the interrupted hold to a new nonce", async () => {
    const card = create();
    const claim = store.markRunning(card.id, 100)!;
    const attempt = store.createBoardAttempt(claim, session.id, birthId, new AbortController().signal)!;
    await withTaskBoardAttempt(attempt, session.id, birthId, async () => {
      expect(store.applyBoardAction(attempt, { kind: "block", text: "fixture block" })).not.toBeNull();
    });
    const connection = new Database(dbFile);
    try {
      connection.exec(`CREATE TRIGGER stop_settlement BEFORE INSERT ON task_board_lifecycle
        BEGIN SELECT RAISE(ABORT, 'fixture commit refusal'); END`);
      expect(() => store.markRetry(card.id, failure, 200, 300, claim)).toThrow("fixture commit refusal");
      expect(store.get(card.id)).toMatchObject({ status: "running", startedAt: 100 });
      expect(store.listRuns(card.id)[0]?.outcome).toBeNull();
      connection.exec("DROP TRIGGER stop_settlement");
    } finally { connection.close(); }
    store.close(); store = open();
    expect(store.recoverInterrupted({ staleAfterMs: 1, now: 250, isOwnerGone: () => true })).toEqual([card.id]);
    expect(store.get(card.id)?.status).toBe("pending");
    expect((await runner("failed").runOne(card.id))?.status).toBe("pending");
    expect(store.listBoardComments(card.id, allow)?.map(comment => comment.kind)).toEqual(["block"]);
  });

  it("rolls back both completion and the future firing when recurring settlement fails before commit", async () => {
    const card = create(true);
    const claim = store.markRunning(card.id, 100)!;
    const attempt = store.createBoardAttempt(claim, session.id, birthId, new AbortController().signal)!;
    await withTaskBoardAttempt(attempt, session.id, birthId, async () => {
      expect(store.applyBoardAction(attempt, { kind: "block", text: "fixture block" })).not.toBeNull();
    });
    const connection = new Database(dbFile);
    try {
      connection.exec(`CREATE TRIGGER stop_recurring_commit BEFORE INSERT ON task_board_lifecycle
        BEGIN SELECT RAISE(ABORT, 'fixture recurring commit refusal'); END`);
      expect(() => store.completeHeldRecurring(claim, 300, 200)).toThrow("fixture recurring commit refusal");
      expect(store.get(card.id)).toMatchObject({
        status: "running", startedAt: 100, completedAt: null, scheduledFor: card.scheduledFor,
      });
      expect(store.listRuns(card.id)[0]?.outcome).toBeNull();
      connection.exec("DROP TRIGGER stop_recurring_commit");
    } finally { connection.close(); }
    store.close(); store = open();
    expect(store.recoverInterrupted({ staleAfterMs: 1, now: 250, isOwnerGone: () => true })).toEqual([card.id]);
    expect((await runner("reply").runOne(card.id))?.status).toBe("pending");
  });

  it("refuses a legacy retry explicitly so an older drain can skip the fenced row", async () => {
    const card = create();
    const ordinary = create();
    expect((await runner("failed").runOne(card.id))?.status).toBe("pending");
    const connection = new Database(dbFile);
    try {
      const legacyClaim = connection.prepare(`
        UPDATE tasks SET status = 'running', attempts = attempts + 1, started_at = ?
        WHERE id = ? AND status = 'pending'
      `);
      expect(() => legacyClaim.run(100, card.id)).toThrow("task board lifecycle requires the current writer");
      expect(legacyClaim.run(100, ordinary.id).changes).toBe(1);
    } finally { connection.close(); }
    expect(store.get(card.id)?.status).toBe("pending");
    expect((await runner("failed").runOne(card.id))?.status).toBe("pending");
  });

  it("uses the nonce to refuse a late outcome even with an identical startedAt", async () => {
    const card = create();
    const first = store.markRunning(card.id, 100)!;
    const attempt = store.createBoardAttempt(first, session.id, birthId, new AbortController().signal)!;
    await withTaskBoardAttempt(attempt, session.id, birthId, async () => {
      expect(store.applyBoardAction(attempt, { kind: "block", text: "old result" })).not.toBeNull();
    });
    store.recoverInterrupted({ staleAfterMs: 1, now: 200, isOwnerGone: () => true });
    const next = store.markRunning(card.id, 100)!;
    expect(store.isCurrentRun(first)).toBe(false);
    expect(() => store.markRetry(card.id, failure, 300, 400, first)).toThrow();
    expect(store.isCurrentRun(next)).toBe(true);
    expect(store.get(card.id)?.status).toBe("running");
  });
});
