import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { DrainOutcome } from "../tasks/task-runner.js";
import { TaskStore } from "../tasks/task-store.js";
import { StructuredLogger, type LogRecord } from "../tracing/structured-logger.js";
import type { FileWatcherFactory } from "./file-trigger-watcher.js";
import { FileTriggerManager } from "./file-trigger-manager.js";
import { Scheduler, type SchedulerClock } from "./scheduler.js";
import type { SchedulerLeadership } from "./scheduler-leadership.js";
import { fakeWatcherFactory, manualClock, memoryFs, recorder, triggerConfig } from "./file-trigger-test-helpers.js";

// ATO-2508: two processes on one state dir around a leadership
// hand-over. The new leader starts its watchers on the tick it takes
// the lock; the old one closes its own only on its next tick. A file
// written in between must file one task, not two.

const HOME = resolve("/home/user");
const INBOX = join(HOME, "Inbox");
const outcome: DrainOutcome = { drained: 0, completed: 0, failed: 0, blocked: 0, cancelled: 0, retried: 0, retryPending: 0, nextRetryAt: null };
const settle = () => new Promise<void>((done) => setImmediate(done));

let stateDir: string;
const stores: TaskStore[] = [];
function durableFire(out: ReturnType<typeof recorder>) {
  const store = new TaskStore({ dbFile: join(stateDir, "tasks.sqlite") });
  stores.push(store);
  return {
    fire: (task: Parameters<typeof out.fire>[0], key: string, fileKey: string) => {
      if (store.createFileTrigger(key, { userMessage: task.userMessage, origin: "scheduler", triggerSource: "file", maxAttempts: 1 }, Date.now(), fileKey)) out.fire(task);
    },
    forget: (fileKey: string) => store.forgetFileTrigger(fileKey),
  };
}
beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), "file-trigger-handover-"));
});
afterEach(() => {
  vi.useRealTimers();
  for (const store of stores.splice(0)) store.close();
  rmSync(stateDir, { recursive: true, force: true });
});

function world() {
  const disk = memoryFs();
  disk.dirs.add(INBOX);
  const time = manualClock();
  const holder = { pid: "A" };
  const definitions = { inbox: triggerConfig({ path: "~/Inbox", events: ["add"] }) };

  const processOn = (pid: string, factoryOverride?: FileWatcherFactory) => {
    const handlers: Array<() => void> = [];
    const clock: SchedulerClock = {
      now: () => 0,
      setInterval: (handler) => handlers.push(handler),
      clearInterval: () => {},
    };
    const { factory, watches } = fakeWatcherFactory();
    const out = recorder();
    const records: LogRecord[] = [];
    let scheduler: Scheduler | null = null;
    const manager = new FileTriggerManager({
      definitions, factory: factoryOverride ?? factory, fs: disk.fs, clock: time.clock, homeDir: HOME, ...durableFire(out),
      confirmLeader: () => scheduler?.confirmLeadership() ?? false,
      logger: new StructuredLogger({ level: "debug", sinks: [record => records.push(record)] }),
    });
    const release = vi.fn();
    const leadership: SchedulerLeadership = { isLeader: () => holder.pid === pid, release };
    scheduler = new Scheduler({
      taskRunner: { runDue: vi.fn().mockResolvedValue(outcome) },
      tickMs: 5_000, batch: 1, clock, leadership,
      onLeadershipChange: (leading) => manager.setLeader(leading),
      sidecars: [{ tick: async () => { await manager.retry(); } }],
    });
    scheduler.start();
    return { scheduler, manager, watches, out, records, release, tick: () => handlers[0]!() };
  };
  return { disk, time, holder, processOn };
}

describe("file triggers across a leadership hand-over (ATO-2508)", () => {
  it.each(["stop", "leadership loss"])("bounds %s during a blocked root stat and fences its late completion", async (action) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world(); const a = w.processOn("A");
    const originalStat = w.disk.fs.stat;
    let finishStat!: (value: Awaited<ReturnType<typeof originalStat>>) => void;
    w.disk.fs.stat = path => path === INBOX
      ? new Promise(resolve => { finishStat = resolve; }) : originalStat(path);
    a.tick(); await settle();
    const stopped = vi.fn();
    const stopping = (action === "stop" ? a.scheduler.stop() : a.manager.setLeader(false)).then(stopped);
    await settle(); await vi.advanceTimersByTimeAsync(2000);
    expect(stopped).toHaveBeenCalledOnce();
    if (action === "stop") expect(a.release).toHaveBeenCalledOnce();
    finishStat(await originalStat(INBOX)); await settle();
    expect(a.watches).toEqual([]);
    expect(a.manager.activeNames()).toEqual([]);
    await stopping; await a.scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("skips a blocked root after the create grace, serves a healthy root and retries on the next tick", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world(); const a = w.processOn("A");
    const healthy = join(HOME, "Healthy"); w.disk.dirs.add(healthy);
    await a.manager.reload({
      inbox: triggerConfig({ path: "~/Inbox" }),
      healthy: triggerConfig({ path: healthy }),
    });
    const originalStat = w.disk.fs.stat;
    w.disk.fs.stat = path => path === INBOX ? new Promise(() => {}) : originalStat(path);
    a.tick(); await settle();
    await vi.advanceTimersByTimeAsync(1999);
    expect(a.watches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(a.manager.activeNames()).toEqual(["healthy"]);
    expect(a.records.some(r => r.level === "warn" && /create grace expired/.test(r.message))).toBe(true);
    a.watches[0]!.listeners.onReady();
    const file = join(healthy, "new.pdf"); w.disk.write(file, "%PDF");
    a.watches[0]!.listeners.onEvent("add", file);
    w.time.flush(); await a.manager.watcher("healthy")!.whenIdle();
    expect(a.out.fired).toHaveLength(1);
    w.disk.fs.stat = originalStat;
    a.tick(); await settle();
    expect(a.manager.activeNames().sort()).toEqual(["healthy", "inbox"]);
    expect(a.watches).toHaveLength(2);
    await a.scheduler.stop();
    expect(a.release).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds outstanding native operations when a root remains blocked across retries", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world(); const a = w.processOn("A");
    const originalStat = w.disk.fs.stat;
    const outstanding: Array<(value: null) => void> = [];
    w.disk.fs.stat = path => path === INBOX
      ? new Promise(resolve => outstanding.push(resolve)) : originalStat(path);
    for (let tick = 0; tick < 8; tick++) {
      a.tick(); await settle(); await vi.advanceTimersByTimeAsync(2000);
    }
    expect(outstanding).toHaveLength(2);
    w.disk.fs.stat = originalStat;
    outstanding[0]!(null); await settle();
    a.tick(); await settle();
    expect(a.manager.activeNames()).toEqual(["inbox"]);
    await a.scheduler.stop();
    outstanding[1]!(null); await settle();
    expect(a.release).toHaveBeenCalledOnce();
    expect(a.watches).toHaveLength(1);
  });

  it("bounds watcher opening and closes a handle returned after shutdown without delivering events", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let finishOpen!: (handle: { close(): Promise<void> }) => void;
    let listeners!: Parameters<FileWatcherFactory>[2];
    const factory: FileWatcherFactory = (...args) => {
      listeners = args[2];
      return new Promise<{ close(): Promise<void> }>(resolve => { finishOpen = resolve; });
    };
    const w = world(); const a = w.processOn("A", factory);
    a.tick(); await settle();
    await vi.advanceTimersByTimeAsync(2000);
    expect(a.manager.activeNames()).toEqual([]);
    expect(a.records.some(r => r.level === "warn" && /create grace expired/.test(r.message))).toBe(true);
    await a.scheduler.stop();
    expect(a.release).toHaveBeenCalledOnce();
    const close = vi.fn().mockResolvedValue(undefined);
    finishOpen({ close }); await settle();
    expect(close).toHaveBeenCalledOnce();
    const file = join(INBOX, "late.pdf"); w.disk.write(file, "%PDF");
    listeners.onReady(); listeners.onEvent("add", file); w.time.flush(); await settle();
    expect(a.out.fired).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["pending", "in-flight"])("bounds scheduler shutdown with a blocked %s stat and releases leadership", async (phase) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world(); const a = w.processOn("A");
    a.tick(); await settle(); a.watches[0]!.listeners.onReady();
    const file = join(INBOX, "blocked.pdf"); w.disk.write(file, "%PDF");
    const originalStat = w.disk.fs.stat;
    let finishStat!: (value: Awaited<ReturnType<typeof originalStat>>) => void;
    w.disk.fs.stat = path => path === file
      ? new Promise(resolve => { finishStat = resolve; }) : originalStat(path);
    a.watches[0]!.listeners.onEvent("add", file);
    const oldWatcher = a.manager.watcher("inbox")!;
    const forget = vi.spyOn(stores[stores.length - 1]!, "forgetFileTrigger");
    if (phase === "in-flight") {
      w.time.flush(); await settle();
      // This callback is queued behind the blocked stat, and must be abandoned too.
      a.watches[0]!.listeners.onEvent("unlink", join(INBOX, "removed.pdf"));
    }
    const stopped = vi.fn();
    const stopping = a.scheduler.stop().then(stopped);
    await settle();
    await vi.advanceTimersByTimeAsync(1999);
    expect(stopped).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(stopped).toHaveBeenCalledOnce();
    expect(a.release).toHaveBeenCalledOnce();
    expect(oldWatcher.isStopped).toBe(true);
    expect(a.records.some(record => record.level === "warn" && /stop grace expired/.test(record.message))).toBe(true);
    expect(w.time.pending()).toBe(0);
    // Finishing an abandoned native operation must not file a late task.
    finishStat(await originalStat(file));
    await oldWatcher.whenIdle(); await stopping;
    expect(a.out.fired).toEqual([]);
    expect(forget).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("can reacquire leadership after abandoning a blocked pending stat", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world(); const a = w.processOn("A");
    a.tick(); await settle(); a.watches[0]!.listeners.onReady();
    const file = join(INBOX, "blocked-handover.pdf"); w.disk.write(file, "%PDF");
    const originalStat = w.disk.fs.stat;
    let finishStat!: (value: Awaited<ReturnType<typeof originalStat>>) => void;
    w.disk.fs.stat = path => path === file
      ? new Promise(resolve => { finishStat = resolve; }) : originalStat(path);
    a.watches[0]!.listeners.onEvent("add", file);
    const oldWatcher = a.manager.watcher("inbox")!;
    const lost = a.manager.setLeader(false);
    const resumed = vi.fn();
    const regained = a.manager.setLeader(true).then(resumed);
    await settle(); await vi.advanceTimersByTimeAsync(2000);
    expect(resumed).toHaveBeenCalledOnce();
    expect(a.watches).toHaveLength(2);
    expect(a.watches[0]!.closed).toBe(true);
    finishStat(await originalStat(file));
    await oldWatcher.whenIdle(); await lost; await regained;
    expect(a.out.fired).toEqual([]);
    a.watches[1]!.listeners.onReady();
    const next = join(INBOX, "after-reacquire.pdf"); w.disk.write(next, "%PDF");
    a.watches[1]!.listeners.onEvent("add", next);
    w.time.flush(); await a.manager.watcher("inbox")!.whenIdle();
    expect(a.out.fired).toHaveLength(1);
    await a.scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("delivers pending events on scheduler stop without consuming the stop grace", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world(); const a = w.processOn("A");
    a.tick(); await settle(); a.watches[0]!.listeners.onReady();
    const file = join(INBOX, "pending-at-shutdown.pdf"); w.disk.write(file, "%PDF");
    a.watches[0]!.listeners.onEvent("add", file);
    const stopped = vi.fn();
    const stopping = a.scheduler.stop().then(stopped);
    await settle();
    expect(stopped).toHaveBeenCalledOnce();
    expect(a.release).toHaveBeenCalledOnce();
    expect(a.out.fired).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    await stopping;
  });

  it("delivers pending events when the old leader ticks before debounce finishes", async () => {
    const w = world();
    const a = w.processOn("A"); const b = w.processOn("B");
    a.tick(); b.tick(); await settle();
    a.watches[0]!.listeners.onReady();
    const file = join(INBOX, "pending-at-loss.pdf");
    w.disk.write(file, "%PDF");
    a.watches[0]!.listeners.onEvent("add", file);
    const oldWatcher = a.manager.watcher("inbox")!;
    w.holder.pid = "B";
    b.tick(); await settle();
    b.watches[0]!.listeners.onEvent("add", file); // Initial scan, ignored.
    b.watches[0]!.listeners.onReady();
    a.tick(); await settle(); // Loss noticed before the debounce timer.
    w.time.flush(); await oldWatcher.whenIdle();
    expect(a.watches[0]!.closed).toBe(true);
    expect(a.out.fired.length + b.out.fired.length).toBe(1);

    // A late delivery from B must lose the atomic claim.
    b.watches[0]!.listeners.onEvent("add", file);
    w.time.flush(); await b.manager.watcher("inbox")!.whenIdle();
    expect(a.out.fired.length + b.out.fired.length).toBe(1);
    await a.scheduler.stop(); await b.scheduler.stop();
  });

  it("forgets the durable receipt when a file is removed and restored with identical metadata", async () => {
    const w = world(); const a = w.processOn("A");
    a.tick(); await settle(); a.watches[0]!.listeners.onReady();
    const file = join(INBOX, "restored.pdf");
    w.disk.write(file, "%PDF", 123); a.watches[0]!.listeners.onEvent("add", file);
    w.time.flush(); await a.manager.watcher("inbox")!.whenIdle();
    w.disk.files.delete(file); a.watches[0]!.listeners.onEvent("unlink", file);
    w.disk.write(file, "%PDF", 123); a.watches[0]!.listeners.onEvent("add", file);
    w.time.flush(); await a.manager.watcher("inbox")!.whenIdle();
    expect(a.out.fired).toHaveLength(2);
    await a.scheduler.stop();
  });

  it("keeps the old leader's debounced event when the new leader scans it as pre-existing", async () => {
    const w = world();
    const a = w.processOn("A"); const b = w.processOn("B");
    a.tick(); b.tick(); await settle();
    a.watches[0]!.listeners.onReady();
    const file = join(INBOX, "during-debounce.pdf");
    w.disk.write(file, "%PDF");
    a.watches[0]!.listeners.onEvent("add", file);
    const oldWatcher = a.manager.watcher("inbox")!;
    w.holder.pid = "B";
    b.tick(); await settle();
    b.watches[0]!.listeners.onEvent("add", file); // Initial scan, ignored.
    b.watches[0]!.listeners.onReady();
    w.time.flush(); await oldWatcher.whenIdle();
    await b.manager.watcher("inbox")!.whenIdle();
    expect(a.out.fired.length + b.out.fired.length).toBe(1);
    await a.scheduler.stop(); await b.scheduler.stop();
  });
  it("files one task for a file written before the old leader's next tick", async () => {
    const w = world();
    const a = w.processOn("A");
    const b = w.processOn("B");
    a.tick();
    b.tick();
    await settle();
    expect(a.watches).toHaveLength(1);
    expect(b.watches).toHaveLength(0);
    a.watches[0]!.listeners.onReady();

    // B takes the lock (the Telegram owner claiming scheduler.lock) and
    // starts watching on that same tick; A has not ticked since.
    w.holder.pid = "B";
    b.tick();
    await settle();
    expect(b.watches).toHaveLength(1);
    b.watches[0]!.listeners.onReady();
    expect(a.watches[0]!.closed).toBe(false);

    const pdf = join(INBOX, "scan.pdf");
    w.disk.write(pdf, "%PDF");
    const aWatcher = a.manager.watcher("inbox")!;
    const bWatcher = b.manager.watcher("inbox")!;
    a.watches[0]!.listeners.onEvent("add", pdf);
    b.watches[0]!.listeners.onEvent("add", pdf);
    w.time.flush();
    await aWatcher.whenIdle();
    await bWatcher.whenIdle();
    await settle();

    expect([...a.out.fired, ...b.out.fired].map(f => f.userMessage)).toEqual(["add scan.pdf"]);
    // A stood by on the hit itself, not on its next tick.
    expect(a.watches[0]!.closed).toBe(true);
    await a.scheduler.stop();
    await b.scheduler.stop();
  });

  it("the shared claim keeps one task when both processes still pass the leadership check", async () => {
    const w = world();
    const make = () => {
      const { factory, watches } = fakeWatcherFactory();
      const out = recorder();
      const manager = new FileTriggerManager({
        definitions: { inbox: triggerConfig({ path: "~/Inbox", events: ["add"] }) },
        factory, fs: w.disk.fs, clock: w.time.clock, homeDir: HOME, ...durableFire(out),
        confirmLeader: () => true,
      });
      return { manager, watches, out };
    };
    const a = make();
    const b = make();
    await a.manager.setLeader(true);
    await b.manager.setLeader(true);
    a.watches[0]!.listeners.onReady();
    b.watches[0]!.listeners.onReady();
    const pdf = join(INBOX, "scan.pdf");
    w.disk.write(pdf, "%PDF");
    a.watches[0]!.listeners.onEvent("add", pdf);
    b.watches[0]!.listeners.onEvent("add", pdf);
    w.time.flush();
    await a.manager.watcher("inbox")!.whenIdle();
    await b.manager.watcher("inbox")!.whenIdle();
    expect(a.out.fired.length + b.out.fired.length).toBe(1);

    // A later write is a new hit and fires again, once.
    w.disk.write(pdf, "%PDF-2");
    a.watches[0]!.listeners.onEvent("add", pdf);
    b.watches[0]!.listeners.onEvent("add", pdf);
    w.time.flush();
    await a.manager.watcher("inbox")!.whenIdle();
    await b.manager.watcher("inbox")!.whenIdle();
    expect(a.out.fired.length + b.out.fired.length).toBe(2);
  });
});
