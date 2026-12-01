import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import { MemoryStore } from "../memory-store.js";
import { LessonStore } from "../lessons/lesson-store.js";
import { LinkStore } from "../links/link-store.js";
import { ConsolidatorJob, type ConsolidatorJobOptions } from "./consolidator-job.js";
import { DistillRunner } from "./distill-runner.js";
import { ConsolidationStateStore } from "./consolidation-state-store.js";
import { constraintScopeOf, runInMemoryRowScope } from "../memory-constraint-scope.js";
import { makeProviderPolicy } from "../../llm/provider-policy.js";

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
  let options: ConsolidatorJobOptions;
  let onCall: (index: number) => void;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "w112b-contract-"));
    memory = new MemoryStore({ dbFile: join(dir, "memory.sqlite"), maxEntries: 1000 });
    lessons = new LessonStore({ dbFile: join(dir, "memory.sqlite") });
    links = new LinkStore({ db: memory.getDatabaseHandleForEmbeddings() });
    clock = 10_000; calls = 0; outputs = []; logs = []; onCall = () => {};
    options = { enabled: true, intervalMs: INTERVAL, cooldownMs: 0,
      minClusterSize: 3, maxClustersPerTick: 1, requireSharedTag: false, consolidationLeaseMs: 60_000 };
    job = new ConsolidatorJob(options, {
      memoryStore: memory, lessonStore: lessons, linkStore: links, now: () => clock,
      logger: { info: (name: string, fields?: Record<string, unknown>) => logs.push({ name, fields }) } as unknown as StructuredLogger,
      distillRunner: new DistillRunner({ slotId: -1, timeoutMs: 1000, llmComplete: async () => {
        const index = calls++;
        const output = outputs[index] ?? LESSON;
        onCall(index);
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

  it("keeps cursors and backoff writes within the exact row scope", () => {
    const [scopeA, scopeB] = ["/proj/a", "/proj/b"].map((key) => constraintScopeOf(
      makeProviderPolicy({ key, matchedDir: key, allowedProviders: ["local-llama"] }),
    ));
    const state = new ConsolidationStateStore({ db: memory.getDatabaseHandleForEmbeddings() });
    const a = runInMemoryRowScope(scopeA!, () => memory.store({ content: "scoped advice A" }, 1000));
    const b = runInMemoryRowScope(scopeB!, () => memory.store({ content: "scoped advice B" }, 1000));
    runInMemoryRowScope(scopeA!, () => {
      state.writeCursor({ id: a.id, updatedAt: a.updatedAt });
      expect(state.deferAbstained([a.id, b.id], clock, { baseMs: INTERVAL, maxMs: INTERVAL })).toBe(1);
      expect(state.getBackoff(b.id)).toBeNull();
    });
    runInMemoryRowScope(scopeB!, () => {
      expect(state.readCursor()).toBeNull();
      expect(state.getBackoff(b.id)).toBeNull();
      state.writeCursor({ id: b.id, updatedAt: b.updatedAt });
    });
    expect(state.readCursor()).toBeNull();
    state.writeCursor(null);
    runInMemoryRowScope(scopeA!, () => expect(state.readCursor()).toEqual({ id: a.id, updatedAt: a.updatedAt }));
    runInMemoryRowScope(scopeB!, () => expect(state.readCursor()).toEqual({ id: b.id, updatedAt: b.updatedAt }));
  });

  it("resets backoff on a real dedup merge", () => {
    const dedup = new MemoryStore({ dbFile: join(dir, "dedup.sqlite"), maxEntries: 100, dedup: { enabled: true, fts5Threshold: 0.85 } });
    try {
      const state = new ConsolidationStateStore({ db: dedup.getDatabaseHandleForEmbeddings() });
      const note = dedup.store({ content: "Create database backups before deploying application updates", tags: ["deploy", "backup"] }, 1000);
      state.deferAbstained([note.id], clock, { baseMs: INTERVAL, maxMs: INTERVAL });
      const merged = dedup.store({ content: note.content, tags: ["backup"] }, clock);
      expect(merged.id).toBe(note.id);
      expect(merged.tags).toContain("backup");
      expect(state.getBackoff(note.id)).toBeNull();
    } finally { dedup.close(); }
  });

  it("migrates a legacy file in place while preserving notes and their scope", () => {
    const note = memory.store({ content: "legacy deployment advice", tags: ["deploy"], workingDir: "/proj/a" }, 1000);
    const db = memory.getDatabaseHandleForEmbeddings();
    const version = db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get();
    db.exec("ALTER TABLE memories DROP COLUMN consolidation_abstains; ALTER TABLE memories DROP COLUMN consolidation_retry_at");
    memory.close();
    memory = new MemoryStore({ dbFile: join(dir, "memory.sqlite"), maxEntries: 1000 });
    expect(memory.get(note.id)).toMatchObject({ content: note.content, tags: note.tags, workingDir: "/proj/a" });
    expect(memory.getDatabaseHandleForEmbeddings().prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()).toEqual(version);
    expect(new ConsolidationStateStore({ db: memory.getDatabaseHandleForEmbeddings() }).getBackoff(note.id)).toBeNull();
  });

  it("timestamps each cluster lease when that cluster begins", async () => {
    options.maxClustersPerTick = 2; options.consolidationLeaseMs = 135_000;
    triple("first"); const second = triple("second");
    let evolution: string | undefined;
    onCall = (index) => {
      clock += index === 0 ? 120_000 : 70_000;
      if (index === 1) evolution = memory.evolveTags(second[0]!, ["unexpected"], { leaseMs: 135_000, now: clock }).outcome;
    };
    expect((await job.runOnce()).lessonsCreated).toBe(2);
    expect(evolution).toBe("skipped_lease_held");
  });

  it("does not defer a note edited while the model abstains on its old text", async () => {
    const ids = triple("edited"); outputs = [ABSTAIN];
    // Same timestamp intentionally: content identity must protect same-ms edits.
    onCall = () => { memory.updateContent(ids[0]!, "new advice unseen by the model", 1000); };
    await job.runOnce();
    const state = new ConsolidationStateStore({ db: memory.getDatabaseHandleForEmbeddings() });
    expect(state.getBackoff(ids[0]!)).toBeNull();
    expect(state.getBackoff(ids[1]!)).not.toBeNull();
  });

  it("starts the abstain wait when the model finishes", async () => {
    const ids = triple("slow"); outputs = [ABSTAIN];
    onCall = () => { clock += 30_000; };
    await job.runOnce();
    const state = new ConsolidationStateStore({ db: memory.getDatabaseHandleForEmbeddings() });
    expect(state.getBackoff(ids[0]!)?.retryAt).toBe(clock + INTERVAL);
  });
});
