import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TaskStore, type TaskCreateInput } from "./task-store.js";
import { Database } from "../native/load-better-sqlite3.js";
import { spawnSync } from "node:child_process";

let dir: string;
let stores: TaskStore[];
const input: TaskCreateInput = { userMessage: "file contents are untrusted", origin: "scheduler", triggerSource: "file", maxAttempts: 1 };
const open = () => {
  const store = new TaskStore({ dbFile: join(dir, "tasks.sqlite") });
  stores.push(store);
  return store;
};
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "w23-atomic-")); stores = []; });
afterEach(() => { for (const store of stores) store.close(); rmSync(dir, { recursive: true, force: true }); });

describe("atomic durable file-trigger tasks", () => {
  it("expires and prunes receipts after 24 hours", () => {
    const a = open(); const now = Date.now();
    a.createFileTrigger("expired", input, now - 86_400_001);
    expect(a.createFileTrigger("expired", input, now)).not.toBeNull();
    const db = new Database(join(dir, "tasks.sqlite"));
    try { expect(db.prepare("SELECT count(*) AS n FROM task_file_trigger_claims").get()).toEqual({ n: 1 }); }
    finally { db.close(); }
  });
  it("prunes expired receipts at startup even without another file event", () => {
    const a = open(); a.createFileTrigger("expired-on-start", input, Date.now() - 86_400_001);
    a.close(); stores = [];
    open();
    const db = new Database(join(dir, "tasks.sqlite"));
    try { expect(db.prepare("SELECT count(*) AS n FROM task_file_trigger_claims").get()).toEqual({ n: 0 }); }
    finally { db.close(); }
  });
  it("removes the receipt when its task is purged or cancelled", () => {
    const a = open();
    const task = a.createFileTrigger("private-event", { ...input, sessionId: "private" })!;
    a.removeForSession("private");
    expect(a.createFileTrigger("private-event", input)).not.toBeNull();
    expect(a.get(task.id)).toBeNull();
    const next = a.createFileTrigger("cancel-event", input)!;
    a.cancel(next.id);
    expect(a.createFileTrigger("cancel-event", input)).not.toBeNull();
  });
  it.each(["before", "after"])("rolls back a real process crash %s task insertion, then retries after restart", (phase) => {
    open().close(); stores = [];
    const script = `
      import { TaskStore } from ${JSON.stringify(new URL("./task-store.ts", import.meta.url).href)};
      const store = new TaskStore({dbFile: ${JSON.stringify(join(dir, "tasks.sqlite"))}});
      const create = store.create.bind(store);
      store.create = (...args) => {
        if (${JSON.stringify(phase)} === 'before') process.exit(23);
        create(...args);
        process.exit(23);
      };
      store.createFileTrigger('crashed-event', ${JSON.stringify(input)});
    `;
    const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
      cwd: new URL("../../", import.meta.url), stdio: ["ignore", "pipe", "pipe"], timeout: 10_000,
    });
    expect(child.status, child.stderr?.toString()).toBe(23);
    const restarted = open();
    expect(restarted.list()).toEqual([]);
    expect(restarted.createFileTrigger("crashed-event", input)).not.toBeNull();
    expect(restarted.createFileTrigger("crashed-event", input)).toBeNull();
  });
  it("creates exactly one task across independent connections and a restart within the receipt TTL", () => {
    const a = open();
    const b = open();
    const now = Date.now();
    const created = a.createFileTrigger("inbox|file|100|10", input, now)!;
    expect(b.createFileTrigger("inbox|file|100|10", input, now + 1)).toBeNull();
    a.close(); b.close(); stores = [];
    const restarted = open();
    expect(restarted.createFileTrigger("inbox|file|100|10", input, now + 60_000)).toBeNull();
    expect(restarted.list().map(t => t.id)).toEqual([created.id]);
    expect(restarted.createFileTrigger("inbox|file|101|11", input)).not.toBeNull();
  });

  it("rolls a claim back when task validation fails, allowing the new leader to retry", () => {
    const a = open();
    expect(() => a.createFileTrigger("event", { ...input, userMessage: "" })).toThrow();
    expect(open().createFileTrigger("event", input)).not.toBeNull();
    expect(a.list()).toHaveLength(1);
  });

  it("rolls a task back when claim insertion fails; storage errors never fail open", () => {
    const a = open();
    const db = new Database(join(dir, "tasks.sqlite"));
    try {
      db.exec("CREATE TRIGGER reject_file_claim BEFORE INSERT ON task_file_trigger_claims BEGIN SELECT RAISE(ABORT, 'claim unavailable'); END");
      expect(() => a.createFileTrigger("event", input)).toThrow("claim unavailable");
      expect(a.list()).toEqual([]);
      db.exec("DROP TRIGGER reject_file_claim");
      expect(open().createFileTrigger("event", input)).not.toBeNull();
    } finally { db.close(); }
  });
});
