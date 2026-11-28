import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "../native/load-better-sqlite3.js";
import { TaskStore } from "./task-store.js";

describe("incognito boot purge (W11.1)", () => {
  const cleanups: (() => void)[] = [];
  afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
  function fixture() {
    const dir = mkdtempSync(join(tmpdir(), "incognito-boot-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "tasks.sqlite");
    const tasks = new TaskStore({ dbFile: file, ownerProbe: {
      pid: 20, host: "fixture-host", hostUptime: () => 50_000,
      isAlive: () => true, processStartOf: () => null,
    } });
    cleanups.push(() => tasks.close());
    const db = new Database(file);
    cleanups.push(() => db.close());
    const task = tasks.create({ sessionId: "private", userMessage: "W11_PRIVATE_PROMPT_SENTINEL", origin: "cli", maxAttempts: 1 });
    const now = Date.now();
    tasks.markRunning(task.id, now);
    const boot = new TaskStore({ dbFile: file, ownerProbe: {
      pid: 30, host: "fixture-host", hostUptime: () => 50_000,
      isAlive: () => true, processStartOf: () => null,
    } });
    cleanups.push(() => boot.close());
    const purge = () => boot.removeForSessionAtBoot("private", { staleAfterMs: 300_000, now });
    return { dir, db, tasks, boot, task, now, purge };
  }

  it("deletes a recent ownerless claim and its run log, then has nothing to purge", () => {
    const f = fixture();
    f.db.prepare("UPDATE tasks SET run_owner = NULL").run();
    expect(f.purge()).toBe(1);
    expect(f.tasks.get(f.task.id)).toBeNull();
    expect(f.tasks.listRuns(f.task.id)).toEqual([]);
    expect(f.purge()).toBe(0);
  });

  it.each(["broken", "unavailable"])("retains even an old claim when its owner is %s", (kind) => {
    const f = fixture();
    f.db.prepare("UPDATE tasks SET run_owner = ?, started_at = ?").run("not-json", f.now - 600_000);
    // Models the documented failed owner-column migration/read capability.
    if (kind === "unavailable") Object.defineProperty(f.boot, "runOwnersUnavailable", { value: "unreadable" });
    expect(f.purge()).toBeNull();
    expect(f.tasks.get(f.task.id)?.status).toBe("running");
    expect(f.tasks.listRuns(f.task.id)).toHaveLength(1);
  });

  it("does not touch any row while a live owner holds a claim", () => {
    const f = fixture();
    const before = f.tasks.get(f.task.id);
    expect(f.purge()).toBeNull();
    expect(f.tasks.get(f.task.id)).toEqual(before);
    expect(f.tasks.listRuns(f.task.id)).toHaveLength(1);
  });

  it("restores secure_delete FAST exactly after private task removal", () => {
    const f = fixture();
    const bootDb = Reflect.get(f.boot, "db") as InstanceType<typeof Database>;
    bootDb.pragma("secure_delete = FAST");
    expect(bootDb.pragma("secure_delete", { simple: true })).toBe(2);
    f.db.prepare("UPDATE tasks SET run_owner = NULL").run();
    expect(f.purge()).toBe(1);
    expect(bootDb.pragma("secure_delete", { simple: true })).toBe(2);
  });

  it("rolls back the run-log removal when task deletion fails", () => {
    const f = fixture();
    f.db.prepare("UPDATE tasks SET run_owner = NULL").run();
    f.db.exec("CREATE TRIGGER fail_delete BEFORE DELETE ON tasks BEGIN SELECT RAISE(ABORT, 'locked fixture'); END");
    expect(f.purge).toThrow("locked fixture");
    expect(f.tasks.get(f.task.id)?.status).toBe("running");
    expect(f.tasks.listRuns(f.task.id)).toHaveLength(1);
  });

  it("removes private bytes from state files while preserving ordinary data", () => {
    const f = fixture();
    f.tasks.create({ sessionId: "ordinary", userMessage: "W11_ORDINARY_KEEP", origin: "cli", maxAttempts: 1 });
    f.db.prepare("UPDATE tasks SET run_owner = NULL WHERE id = ?").run(f.task.id);
    // Exercise released pages too, with an error larger than one SQLite page.
    f.db.prepare("UPDATE tasks SET last_error = ? WHERE id = ?").run("W11_PRIVATE_ERROR_SENTINEL".repeat(800), f.task.id);
    f.db.pragma("wal_checkpoint(TRUNCATE)");
    expect(f.purge()).toBe(1);
    for (const file of readdirSync(f.dir)) {
      const bytes = readFileSync(join(f.dir, file));
      expect(bytes.includes(Buffer.from("W11_PRIVATE_PROMPT_SENTINEL")), file).toBe(false);
      expect(bytes.includes(Buffer.from("W11_PRIVATE_ERROR_SENTINEL")), file).toBe(false);
    }
    expect(f.tasks.list().map(task => task.userMessage)).toEqual(["W11_ORDINARY_KEEP"]);
  });

  it("reports a pinned WAL reader and completes the same cleanup on retry", () => {
    const f = fixture();
    f.db.prepare("UPDATE tasks SET run_owner = NULL").run();
    f.db.exec("BEGIN");
    f.db.prepare("SELECT user_message FROM tasks").all();
    const onError = vi.fn();
    try {
      expect(f.boot.removeForSessionAtBoot("private", { staleAfterMs: 300_000, onCompactionError: onError })).toBe(1);
      expect(onError).toHaveBeenCalledOnce();
    } finally {
      f.db.exec("ROLLBACK");
    }
    f.boot.compactIncognitoTasks(onError);
    expect(onError).toHaveBeenCalledOnce();
    expect(f.purge()).toBe(0);
    for (const file of readdirSync(f.dir)) {
      expect(readFileSync(join(f.dir, file)).includes(Buffer.from("W11_PRIVATE_PROMPT_SENTINEL")), file).toBe(false);
    }
  });
});
