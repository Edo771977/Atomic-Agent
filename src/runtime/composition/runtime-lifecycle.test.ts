import { describe, expect, it } from "vitest";
import { createRuntimeLifecycle, type RuntimeLifecycleResources } from "./runtime-lifecycle.js";

function fixture(events: string[], schedulerStopped: Promise<void> = Promise.resolve()) {
  const naming = new AbortController();
  naming.signal.addEventListener("abort", () => events.push("naming.abort"));
  const pending = new Set([naming]);
  const close = (name: string) => ({ close: () => { events.push(`${name}.close`); } });
  const resources: RuntimeLifecycleResources = {
    sessionStore: {
      releaseOwnTurns: (_ending, options) => { events.push(options?.keepMarks ? "release.standin" : "release.final"); return 0; },
      ...close("session"),
    },
    logger: { warn: (message) => { events.push(`warn:${message}`); } },
    steeringInbox: { clearAll: () => { events.push("steering.clear"); } },
    shellJobs: { endAll: () => { events.push("shell.endAll"); return []; } },
    reflectionRunner: { abortPending: () => { events.push("reflection.abort"); } },
    pendingSessionNamings: pending,
    turnsInFlight: { settleCancelled: async (grace) => { events.push(`turns.settle:${grace}`); return 0; } },
    browserBackend: { shutdown: async () => { events.push("browser.stop"); } },
    mcpManager: { shutdown: async () => { events.push("mcp.stop"); } },
    profileStore: close("profile"), notesStore: close("notes"),
    lessonStore: close("lesson"), procedureStore: close("procedure"),
    taskStore: close("task"),
    taskRunner: { stop: async (grace) => { events.push(`tasks.stop:${grace}`); return 0; } },
    scheduler: { stop: (grace) => { events.push(`scheduler.stop:${grace}`); return schedulerStopped; } },
    telegramChannelForShutdown: { stop: async () => { events.push("telegram.stop"); } },
    discordChannelForShutdown: { stop: async () => { events.push("discord.stop"); } },
    swarmForShutdown: { stopAll: async () => { events.push("swarm.stop"); } },
    consolidatorJob: { stop: async () => { events.push("consolidator.stop"); } },
    analytics: { shutdown: async () => { events.push("analytics.stop"); } },
    errorReporter: { shutdown: async () => { events.push("reporter.stop"); } },
  };
  return { resources, pending, naming };
}

const order = [
  "release.standin", "tasks.stop:1500", "scheduler.stop:1500", "steering.clear", "shell.endAll",
  "reflection.abort", "naming.abort", "telegram.stop", "discord.stop",
  "swarm.stop", "mcp.stop", "browser.stop", "turns.settle:1500",
  "release.final", "session.close", "profile.close", "lesson.close",
  "procedure.close", "notes.close", "consolidator.stop", "task.close",
  "analytics.stop", "reporter.stop",
];

describe("runtime lifecycle ownership", () => {
  it("preserves ordered teardown and reads resources connected after construction", async () => {
    const events: string[] = [];
    const { resources, naming, pending } = fixture(events);
    let connected = false;
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      get scheduler() { return connected ? resources.scheduler : null; },
      get telegramChannelForShutdown() { return connected ? resources.telegramChannelForShutdown : null; },
      get consolidatorJob() { return connected ? resources.consolidatorJob : null; },
      get analytics() { return connected ? resources.analytics : null; },
      get errorReporter() { return connected ? resources.errorReporter : null; },
    });
    expect(lifecycle.isShutdown()).toBe(false);
    connected = true;
    await lifecycle.shutdown();
    expect(events).toEqual(order);
    expect(naming.signal.aborted).toBe(true);
    expect(pending.size).toBe(0);
    expect(lifecycle.isShutdown()).toBe(true);
    await lifecycle.shutdown();
    expect(events).toEqual(order);
  });

  it("drops the approval-pending reminders before the channels stop", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    let connected = false;
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      get approvalPendingNotifier() {
        return connected ? { dispose: () => { events.push("approvalPending.dispose"); } } : null;
      },
    });
    connected = true;
    await lifecycle.shutdown();
    expect(events.indexOf("approvalPending.dispose")).toBeGreaterThanOrEqual(0);
    expect(events.indexOf("approvalPending.dispose")).toBeLessThan(events.indexOf("telegram.stop"));
  });

  it("stops the language servers beside the shell jobs", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      languageServers: { dispose: () => { events.push("lsp.dispose"); } },
    });
    await lifecycle.shutdown();
    expect(events.indexOf("lsp.dispose")).toBe(events.indexOf("shell.endAll") + 1);
  });

  it("a crashed shutdown (memory guard) stops task runs as crashed, a normal one does not (ATO-1419)", async () => {
    const seen: Array<{ crashed?: boolean } | undefined> = [];
    for (const options of [{ crashed: true }, undefined]) {
      const { resources } = fixture([]);
      const lifecycle = createRuntimeLifecycle({
        ...resources,
        taskRunner: { stop: async (_grace, stopOptions) => { seen.push(stopOptions); return 0; } },
      });
      await lifecycle.shutdown(options);
    }
    expect(seen[0]).toEqual({ crashed: true });
    expect(seen[1]?.crashed).toBeFalsy();
  });

  it("aborts an in-flight prompt enhance on shutdown", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    const enhance = new AbortController();
    const pendingPromptEnhances = new Set([enhance]);
    const lifecycle = createRuntimeLifecycle({ ...resources, pendingPromptEnhances });
    await lifecycle.shutdown();
    expect(enhance.signal.aborted).toBe(true);
    expect(pendingPromptEnhances.size).toBe(0);
  });

  it("keeps the existing scheduler drain position and immediate second-shutdown return", async () => {
    const events: string[] = [];
    let release: () => void = () => {};
    const schedulerStopped = new Promise<void>((resolve) => { release = resolve; });
    const { resources } = fixture(events, schedulerStopped);
    let storesClosed: () => void = () => {};
    const closed = new Promise<void>((resolve) => { storesClosed = resolve; });
    const lifecycle = createRuntimeLifecycle({ ...resources, notesStore: { close: () => { resources.notesStore.close(); storesClosed(); } } });
    const first = lifecycle.shutdown();
    await closed;
    expect(events).toEqual(order.slice(0, 19));
    await lifecycle.shutdown();
    expect(events).toEqual(order.slice(0, 19));
    release();
    await first;
    expect(events).toEqual(order);
  });

  it("continues best-effort cleanup after channel/store errors without a borrowed-handle close", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      telegramChannelForShutdown: { stop: async () => { events.push("telegram.stop"); throw new Error("offline"); } },
      profileStore: { close: () => { events.push("profile.close"); throw new Error("closed"); } },
      turnsInFlight: { settleCancelled: async (grace) => { events.push(`turns.settle:${grace}`); return 2; } },
    });
    await lifecycle.shutdown();
    expect(events.filter((event) => !event.startsWith("warn:"))).toEqual(order);
    expect(events.filter((event) => event.startsWith("warn:"))).toEqual([
      "warn:telegram: shutdown failed", "warn:stopped turns still running at shutdown; recorded as interrupted",
    ]);
  });

  it("says it is stopping from beginShutdown on, before the teardown runs (ATO-1688)", async () => {
    const events: string[] = [];
    const lifecycle = createRuntimeLifecycle(fixture(events).resources);
    expect(lifecycle.isStopping()).toBe(false);
    lifecycle.beginShutdown();
    expect(lifecycle.isStopping()).toBe(true);
    expect(lifecycle.isShutdown()).toBe(false);
    expect(events).toEqual([]);
    await lifecycle.shutdown();
    expect(lifecycle.isStopping()).toBe(true);
    expect(lifecycle.isShutdown()).toBe(true);
  });

  it("a shutdown with no beginShutdown before it is not stopping: the host's own stop stands (ATO-1688)", async () => {
    const lifecycle = createRuntimeLifecycle(fixture([]).resources);
    await lifecycle.shutdown();
    expect(lifecycle.isStopping()).toBe(false);
  });

  it("waits for the bounded task stop before closing its store and reports unfinished runs", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    let stopped: (count: number) => void = () => {};
    const taskRunsStopped = new Promise<number>((resolve) => { stopped = resolve; });
    let closed: () => void = () => {};
    const storesClosed = new Promise<void>((resolve) => { closed = resolve; });
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      taskRunner: { stop: (grace) => { events.push(`tasks.stop:${grace}`); return taskRunsStopped; } },
      notesStore: { close: () => { resources.notesStore.close(); closed(); } },
    });
    const shutdown = lifecycle.shutdown();
    await storesClosed;
    expect(events).not.toContain("task.close");
    stopped(2);
    await shutdown;
    expect(events).toContain("warn:task runs still going at shutdown; left for the next boot");
    expect(events.indexOf("task.close")).toBeGreaterThan(events.indexOf("warn:task runs still going at shutdown; left for the next boot"));
  });

  it("warns for rejected task and scheduler stops while completing cleanup", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      taskRunner: { stop: async (grace) => { events.push(`tasks.stop:${grace}`); throw new Error("task stop failed"); } },
      scheduler: { stop: async (grace) => { events.push(`scheduler.stop:${grace}`); throw new Error("scheduler stop failed"); } },
    });
    await lifecycle.shutdown();
    expect(events.filter((event) => !event.startsWith("warn:"))).toEqual(order);
    expect(events.filter((event) => event.startsWith("warn:"))).toEqual([
      "warn:stopping task runs failed", "warn:scheduler stop failed",
    ]);
  });

  it("aborts the embedding backfill with the other memory work and waits for it before closing the notes store", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    let settle: () => void = () => {};
    const settled = new Promise<void>((resolve) => { settle = resolve; });
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      embeddingBackfill: { stop: async () => { events.push("backfill.stop"); await settled; events.push("backfill.settled"); } },
    });
    const shutdown = lifecycle.shutdown();
    await new Promise((resolve) => setImmediate(resolve));
    expect(events.indexOf("backfill.stop")).toBe(events.indexOf("naming.abort") + 1);
    expect(events).not.toContain("notes.close");
    settle();
    await shutdown;
    expect(events.indexOf("backfill.settled")).toBeLessThan(events.indexOf("notes.close"));
    expect(events.filter((event) => !event.startsWith("backfill."))).toEqual(order);
  });

  it("reports each teardown step to an optional phase hook, in order, around the work it does (issue #106)", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    const lifecycle = createRuntimeLifecycle({
      ...resources,
      telegramChannelForShutdown: { stop: async () => { events.push("telegram.stop"); throw new Error("down"); } },
      traceExport: { shutdown: async () => { events.push("traces.stop"); } },
    });
    const oks: Record<string, boolean | undefined> = {};
    await lifecycle.shutdown({
      onPhase: (phase, edge, ok) => {
        events.push(`${edge === "enter" ? ">" : "<"}${phase}`);
        if (edge === "exit") oks[phase] = ok;
      },
    });
    const work = events.filter((event) => !/^[<>]/.test(event) && !event.startsWith("warn:"));
    expect(work).toEqual([...order, "traces.stop"]);
    const phases = events.filter((event) => /^[<>]/.test(event));
    // Every step enters and exits once, the next one only after the last ended.
    for (let i = 0; i < phases.length; i += 2) {
      expect(phases[i]!.startsWith(">")).toBe(true);
      expect(phases[i + 1]).toBe(`<${phases[i]!.slice(1)}`);
    }
    const names = phases.filter((event) => event.startsWith(">")).map((event) => event.slice(1));
    expect(names).toEqual([
      "compaction", "release-turns", "task-runner-stop", "scheduler-stop", "steering-clear", "shell-jobs",
      "language-servers", "reflection-abort", "pending-aborts", "embedding-backfill-stop", "approval-pending",
      "telegram", "discord", "swarm", "channels", "plugin-mcp-watch", "mcp", "browser", "turns-settle",
      "release-turns-final", "session-store-close", "profile-store-close", "lesson-store-close",
      "procedure-store-close", "embedding-backfill-wait", "notes-store-close", "scheduler-wait",
      "task-runs-wait", "consolidator", "task-store-close", "analytics", "error-reporter", "trace-export",
    ]);
    const within = (phase: string, work: string): void => {
      expect(events.indexOf(`>${phase}`)).toBeLessThan(events.indexOf(work));
      expect(events.indexOf(work)).toBeLessThan(events.indexOf(`<${phase}`));
    };
    within("mcp", "mcp.stop");
    within("browser", "browser.stop");
    within("turns-settle", "turns.settle:1500");
    within("notes-store-close", "notes.close");
    within("consolidator", "consolidator.stop");
    within("analytics", "analytics.stop");
    within("error-reporter", "reporter.stop");
    within("trace-export", "traces.stop");
    expect(oks.telegram).toBe(false);
    expect(oks.mcp).toBe(true);
  });

  it("finishes the teardown when the phase hook itself throws", async () => {
    const events: string[] = [];
    const { resources } = fixture(events);
    const lifecycle = createRuntimeLifecycle(resources);
    await lifecycle.shutdown({ onPhase: () => { throw new Error("hook broke"); } });
    expect(events).toEqual(order);
  });

});

it("cancels the runtime's extraction queue at the start of shutdown", async () => {
  const events: string[] = [];
  const { resources } = fixture(events);
  const lifecycle = createRuntimeLifecycle({
    ...resources, extraction: { shutdown: () => { events.push("extraction.stop"); } },
  });
  await lifecycle.shutdown();
  expect(events).toEqual(["extraction.stop", ...order]);
});
