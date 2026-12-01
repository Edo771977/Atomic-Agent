import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TurnController } from "../../runtime/turn-controller.js";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { runSessionsTrash } from "./session-trash-command.js";

describe("runSessionsTrash — restore ownership and snapshot boundaries", () => {
  let tmp: string;
  let store: SessionStore;
  let turnController: TurnController;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "atomic-agent-trash-restore-"));
    store = new SessionStore({ dbFile: join(tmp, "sessions.sqlite") });
    turnController = new TurnController();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    store.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  function trashed(id: string, stamp = 1_000, workingDir = "/inside", title = "InsideSentinel") {
    const state = createEmptySessionState({
      id,
      workingDir,
      metadata: { title, trashed: true, trashedSetAt: stamp },
    });
    state.turns.push({ kind: "user", text: title, at: stamp });
    expect(store.save(state)).toBe(true);
    return state;
  }

  it("performs the restore while the real turn controller owns the session", async () => {
    const state = trashed("restore-locked");
    const busyAtWrite: boolean[] = [];
    const setTrashed = store.setSessionTrashed.bind(store);
    vi.spyOn(store, "setSessionTrashed").mockImplementation((...args) => {
      busyAtWrite.push(turnController.isBusy(args[0]));
      return setTrashed(...args);
    });

    const out = await runSessionsTrash(store, { verb: "restore", target: state.id }, 4_000, { turnController });

    expect(busyAtWrite).toEqual([true]);
    expect(out.restoredId).toBe(state.id);
    expect(store.load(state.id)?.metadata?.trashed).toBeUndefined();
    expect(store.load(state.id)?.birthId).toBe(state.birthId);
    expect(turnController.isBusy(state.id)).toBe(false);
  });

  it("refuses an already occupied controller rather than restoring after the live turn", async () => {
    const state = trashed("restore-busy");
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const busy = turnController.enqueue({ sessionId: state.id, origin: "tui", run: async () => { entered(); await held; } });
    await ready;
    try {
      expect(turnController.isBusy(state.id)).toBe(true);
      const attempt = Promise.resolve(runSessionsTrash(store, { verb: "restore", target: state.id }, 4_000, { turnController }));
      await Promise.resolve();
      release();
      const out = await attempt;
      expect(out.restoredId).toBeUndefined();
      expect(store.load(state.id)?.metadata?.trashed).toBe(true);
      expect(store.load(state.id)?.birthId).toBe(state.birthId);
    } finally {
      release();
      await busy;
    }
  });

  it("lists only the context folder without reading another folder's session", async () => {
    trashed("inside");
    trashed("outside", 2_000, "/outside", "OutsideSentinel");
    const load = vi.spyOn(store, "load");

    const out = await runSessionsTrash(store, { verb: "list" }, 4_000, { turnController, workingDir: "/inside" });

    expect(out.text).toContain("InsideSentinel");
    expect(out.text).not.toContain("OutsideSentinel");
    expect(out.restoredId).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it("does not restore a session outside the context folder", async () => {
    trashed("inside");
    const outside = trashed("outside", 2_000, "/outside", "OutsideSentinel");

    const out = await runSessionsTrash(store, { verb: "restore", target: outside.id }, 4_000, { turnController, workingDir: "/inside" });

    expect(out.restoredId).toBeUndefined();
    expect(store.load(outside.id)?.metadata?.trashed).toBe(true);
    expect(store.load(outside.id)?.birthId).toBe(outside.birthId);
  });

  it("does not mutate when the initiating context is no longer active", async () => {
    const state = trashed("inactive-context");

    const out = await runSessionsTrash(store, { verb: "restore", target: state.id }, 4_000, {
      turnController, workingDir: "/inside", stillActive: () => false,
    });

    expect(out.restoredId).toBeUndefined();
    expect(store.load(state.id)?.metadata?.trashed).toBe(true);
    expect(store.load(state.id)?.birthId).toBe(state.birthId);
    expect(store.load(state.id)?.metadata?.trashedSetAt).toBe(1_000);
  });

  it("does not restore a new birth that replaced the listed birth", async () => {
    const original = trashed("reused-id");
    let replacement: ReturnType<typeof trashed> | undefined;
    const listTrashed = store.listTrashed.bind(store);
    vi.spyOn(store, "listTrashed").mockImplementationOnce((...args) => {
      const snapshot = listTrashed(...args);
      store.delete(original.id);
      replacement = trashed(original.id, 2_000, "/inside", "ReplacementSentinel");
      return snapshot;
    });

    const out = await runSessionsTrash(store, { verb: "restore", target: original.id }, 4_000, { turnController, workingDir: "/inside" });

    expect(replacement).toBeDefined();
    expect(replacement?.birthId).not.toBe(original.birthId);
    expect(out.restoredId).toBeUndefined();
    expect(store.load(original.id)?.birthId).toBe(replacement?.birthId);
    expect(store.load(original.id)?.metadata?.trashed).toBe(true);
    expect(store.load(original.id)?.metadata?.trashedSetAt).toBe(2_000);
  });

  it("does not restore a later Trash event for the same birth", async () => {
    const state = trashed("retrashed");
    const listTrashed = store.listTrashed.bind(store);
    vi.spyOn(store, "listTrashed").mockImplementationOnce((...args) => {
      const snapshot = listTrashed(...args);
      store.setSessionTrashed(state.id, false, 2_000);
      store.setSessionTrashed(state.id, true, 3_000);
      return snapshot;
    });

    const out = await runSessionsTrash(store, { verb: "restore", target: state.id }, 4_000, { turnController, workingDir: "/inside" });

    expect(out.restoredId).toBeUndefined();
    expect(store.load(state.id)?.birthId).toBe(state.birthId);
    expect(store.load(state.id)?.metadata?.trashed).toBe(true);
    expect(store.load(state.id)?.metadata?.trashedSetAt).toBe(3_000);
  });
});
