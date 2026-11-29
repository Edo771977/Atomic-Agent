import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptySessionState, type SessionState } from "../session/index.js";

import { FileCheckpointStore, fileCheckpointsRoot } from "../tools/os/fs/fs-checkpoint-store.js";

import { startTestHarness, type Harness } from "./test-harness.js";

/** Lets the test act while the rewind is restoring files (issue #74 item 17). */
const hooks = vi.hoisted(() => ({ duringRestore: null as null | (() => Promise<void>) }));

vi.mock("../tools/os/fs/fs-checkpoint-restore.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../tools/os/fs/fs-checkpoint-restore.js")>();
  return {
    ...actual,
    applyFileRestore: async (...args: Parameters<typeof actual.applyFileRestore>) => {
      await hooks.duringRestore?.();
      return actual.applyFileRestore(...args);
    },
  };
});

describe.each([true, false])("rewind holds the chat's turn lock (conversation: %s)", (conversation) => {
  let harness: Harness;
  beforeEach(async () => { harness = await startTestHarness(); });
  afterEach(async () => { hooks.duringRestore = null; await harness.cleanup(); });

  it("a turn sent while files are restored runs after the rewind instead of being overwritten", async () => {
    const state: SessionState = {
      ...createEmptySessionState({ id: "rw-lock", workingDir: harness.workingDir }),
      status: "completed",
      turns: [
        { kind: "user", text: "first", at: 100 },
        { kind: "assistant_reply", text: "one", at: 110 },
        { kind: "user", text: "second", at: 200 },
        { kind: "assistant_reply", text: "two", at: 210 },
      ],
      turnCount: 2,
      macroTurnStarts: [2, 4],
    };
    harness.runtime.sessionStore.save(state);
    let turn: Promise<unknown> | undefined;
    hooks.duringRestore = async () => {
      hooks.duringRestore = null;
      expect(harness.runtime.turnController.isBusy(state.id)).toBe(true);
      const latest = harness.runtime.sessionStore.load("rw-lock")!;
      turn = harness.runtime.runTurn(latest, "sent during the rewind", { origin: "http" });
      // Give an unlocked turn every chance to finish before the rewind saves.
      await Promise.race([turn.catch(() => undefined), new Promise((r) => setTimeout(r, 1000))]);
    };
    const res = await fetch(`${harness.baseUrl}/api/sessions/rw-lock/rewind`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ priorQuestions: 1, expectText: "second", conversation }),
    });
    expect(res.status).toBe(200);
    await turn;
    const stored = harness.runtime.sessionStore.load("rw-lock")!;
    const texts = stored.turns.filter((t) => t.kind === "user").map((t) => (t as { text: string }).text);
    expect(texts).toEqual(conversation ? ["first", "sent during the rewind"] : ["first", "second", "sent during the rewind"]);
  });

  it("an unrelated write during the restore (a next-step suggestion) neither refuses nor is lost", async () => {
    const state: SessionState = {
      ...createEmptySessionState({ id: "rw-meta", workingDir: harness.workingDir }),
      status: "completed",
      turns: [
        { kind: "user", text: "first", at: 100 },
        { kind: "assistant_reply", text: "one", at: 110 },
        { kind: "user", text: "second", at: 200 },
        { kind: "assistant_reply", text: "two", at: 210 },
      ],
      turnCount: 2,
      macroTurnStarts: [2, 4],
    };
    harness.runtime.sessionStore.save(state);
    hooks.duringRestore = async () => {
      hooks.duringRestore = null;
      expect(harness.runtime.turnController.isBusy(state.id)).toBe(true);
      const latest = harness.runtime.sessionStore.load("rw-meta")!;
      harness.runtime.sessionStore.save({ ...latest, metadata: { ...latest.metadata, note: "kept" }, updatedAt: latest.updatedAt + 5 });
    };
    const res = await fetch(`${harness.baseUrl}/api/sessions/rw-meta/rewind`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ priorQuestions: 1, expectText: "second", conversation }),
    });
    expect(res.status).toBe(200);
    const stored = harness.runtime.sessionStore.load("rw-meta")!;
    expect(stored.turns.map((t) => t.kind)).toEqual(conversation ? ["user", "assistant_reply"] : ["user", "assistant_reply", "user", "assistant_reply"]);
    expect(stored.metadata.note).toBe("kept");
  });

  it("a row after the point rewritten during the restore, count unchanged, refuses with plan_changed (issue #87)", async () => {
    const state: SessionState = {
      ...createEmptySessionState({ id: "rw-row", workingDir: harness.workingDir }),
      status: "completed",
      turns: [
        { kind: "user", text: "first", at: 100 },
        { kind: "assistant_reply", text: "one", at: 110 },
        { kind: "user", text: "second", at: 200 },
        { kind: "assistant_reply", text: "two", at: 210 },
      ],
      turnCount: 2,
      macroTurnStarts: [2, 4],
    };
    harness.runtime.sessionStore.save(state);
    hooks.duringRestore = async () => {
      hooks.duringRestore = null;
      // Another process rewrites the reply: same count, same last row time and kind.
      const latest = harness.runtime.sessionStore.load("rw-row")!;
      const turns = latest.turns.map((t, i) => (i === 3 ? { ...t, text: "two, rewritten" } : t));
      harness.runtime.sessionStore.save({ ...latest, turns });
    };
    const res = await fetch(`${harness.baseUrl}/api/sessions/rw-row/rewind`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ priorQuestions: 1, expectText: "second", conversation }),
    });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("plan_changed");
    const stored = harness.runtime.sessionStore.load("rw-row")!;
    expect(stored.turns).toHaveLength(4);
    expect((stored.turns[3] as { text: string }).text).toBe("two, rewritten");
  });

  it("a copy damaged after the in-lock plan, right before the write, is caught by the apply step (issue #87)", async () => {
    const state: SessionState = {
      ...createEmptySessionState({ id: "rw-dmg", workingDir: harness.workingDir }),
      status: "completed",
      turns: [
        { kind: "user", text: "first", at: 100 },
        { kind: "assistant_reply", text: "one", at: 110 },
        { kind: "user", text: "second", at: 200 },
        { kind: "assistant_reply", text: "two", at: 210 },
      ],
      turnCount: 2,
      macroTurnStarts: [2, 4],
    };
    harness.runtime.sessionStore.save(state);
    const file = join(harness.workingDir, "f.txt");
    writeFileSync(file, "f0");
    const store = new FileCheckpointStore(fileCheckpointsRoot(harness.runtime.config.paths.stateDir), () => 205);
    await store.capture("rw-dmg", file, "os.fs.edit");
    writeFileSync(file, "f1");
    hooks.duringRestore = async () => {
      hooks.duringRestore = null;
      const entry = (await store.since("rw-dmg", 200)).entries[0]!;
      writeFileSync(join(store.sessionDir("rw-dmg"), entry.file!), "XX");
    };
    const res = await fetch(`${harness.baseUrl}/api/sessions/rw-dmg/rewind`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ priorQuestions: 1, expectText: "second", conversation }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "restore_failed" }, failed: [{ path: file, error: "saved copy is damaged" }] });
    expect(readFileSync(file, "utf8")).toBe("f1");
    expect(harness.runtime.sessionStore.load("rw-dmg")!.turns).toHaveLength(4);
  });
});
