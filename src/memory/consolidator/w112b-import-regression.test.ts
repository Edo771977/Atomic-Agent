import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import { MemoryStore } from "../memory-store.js";
import { LessonStore } from "../lessons/lesson-store.js";
import { LinkStore } from "../links/link-store.js";
import { ConsolidatorJob } from "./consolidator-job.js";
import { DistillRunner } from "./distill-runner.js";
import { ConsolidationStateStore } from "./consolidation-state-store.js";

const ABSTAIN = 'LESSON activation="(no consensus)"; principle="(no durable advice)"\n';
const LESSON = 'LESSON activation="When deploying"; principle="Keep a backup before deployment."\n';
const INTERVAL = 60_000;

describe("W11.2b import contracts", () => {
  let dir: string;
  let memory: MemoryStore;
  let lessons: LessonStore;
  let links: LinkStore;
  let job: ConsolidatorJob;
  let clock: number;
  let calls: number;
  let outputs: Array<string | Error>;
  let logs: Array<{ name: string; fields?: Record<string, unknown> }>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "w112b-contract-"));
    memory = new MemoryStore({ dbFile: join(dir, "memory.sqlite"), maxEntries: 1000 });
    lessons = new LessonStore({ dbFile: join(dir, "memory.sqlite") });
    links = new LinkStore({ db: memory.getDatabaseHandleForEmbeddings() });
    clock = 10_000; calls = 0; outputs = []; logs = [];
    job = new ConsolidatorJob({ enabled: true, intervalMs: INTERVAL, cooldownMs: 0,
      minClusterSize: 3, maxClustersPerTick: 1, requireSharedTag: false, consolidationLeaseMs: 60_000 }, {
      memoryStore: memory, lessonStore: lessons, linkStore: links, now: () => clock,
      logger: { info: (name: string, fields?: Record<string, unknown>) => logs.push({ name, fields }) } as unknown as StructuredLogger,
      distillRunner: new DistillRunner({ slotId: -1, timeoutMs: 1000, llmComplete: async () => {
        const output = outputs[calls++] ?? LESSON;
        if (output instanceof Error) throw output;
        return { content: output, reasoningContent: null, finishReason: "stop", usage: null } as never;
      } }),
    });
  });
  afterEach(() => { job.stop(); lessons.close(); memory.close(); rmSync(dir, { recursive: true, force: true }); });
  const triple = (label: string, at = 1000) => {
    const notes = [0, 1, 2].map((i) => memory.store({ content: `${label} advice ${i}`, tags: [label], workingDir: "/proj/a" }, at));
    for (let i = 1; i < notes.length; i++) links.add({ fromId: notes[i - 1]!.id, toId: notes[i]!.id, kind: "RELATES_TO" });
    return notes.map((n) => n.id);
  };

  it("moves past an abstained cluster without archiving its notes", async () => {
    const stubborn = triple("stubborn"); const other = triple("other");
    outputs = [ABSTAIN, LESSON];
    expect((await job.runOnce()).lessonsAbstained).toBe(1);
    clock++;
    expect((await job.runOnce()).lessonsCreated).toBe(1);
    for (const id of other) expect(memory.getConsolidatedInto(id)).not.toBeNull();
    for (const id of stubborn) expect(memory.getConsolidatedInto(id)).toBeNull();
  });

  it("waits one interval then doubles the next abstain wait", async () => {
    triple("stubborn"); outputs = [ABSTAIN, ABSTAIN, LESSON];
    await job.runOnce();
    clock += INTERVAL - 1; await job.runOnce(); expect(calls).toBe(1);
    clock++; await job.runOnce(); expect(calls).toBe(2);
    clock += INTERVAL; await job.runOnce(); expect(calls).toBe(2);
    clock += INTERVAL; expect((await job.runOnce()).lessonsCreated).toBe(1);
  });

  it("retries a transient model failure on the next tick", async () => {
    triple("transient"); outputs = [new Error("synthetic failure"), LESSON];
    expect((await job.runOnce()).failures).toBe(1);
    clock++; expect((await job.runOnce()).lessonsCreated).toBe(1);
  });

  it("reaches a linked triple older than a full page of singleton notes", async () => {
    const old = triple("old");
    for (let i = 0; i < 200; i++) memory.store({ content: `singleton ${i}` }, 5000);
    expect((await job.runOnce()).lessonsCreated).toBe(0);
    expect((await job.runOnce()).lessonsCreated).toBe(1);
    for (const id of old) expect(memory.getConsolidatedInto(id)).not.toBeNull();
  });

  it("logs exactly one summary on an empty tick", async () => {
    await job.runOnce();
    expect(logs.filter((l) => l.name === "consolidator.tick")).toHaveLength(1);
  });

  it("adds nullable backoff columns without changing the existing schema version", () => {
    const columns = memory.getDatabaseHandleForEmbeddings().prepare("PRAGMA table_info(memories)").all() as Array<{ name: string }>;
    expect(columns.map((c) => c.name)).toEqual(expect.arrayContaining(["consolidation_abstains", "consolidation_retry_at"]));
  });

  it.each(["content", "tags"])("clears a persisted abstain when %s changes", (kind) => {
    const note = memory.store({ content: "original deploy advice", tags: ["deploy"] }, 1000);
    const state = new ConsolidationStateStore({ db: memory.getDatabaseHandleForEmbeddings() });
    state.deferAbstained([note.id], clock, { baseMs: INTERVAL, maxMs: 7 * INTERVAL });
    if (kind === "content") memory.updateContent(note.id, "revised deploy advice", clock);
    else memory.evolveTags(note.id, ["revised"], { leaseMs: 0, now: clock });
    expect(state.getBackoff(note.id)).toBeNull();
  });
});
