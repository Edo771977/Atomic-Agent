import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TurnController } from "../../runtime/turn-controller.js";
import { SessionStore } from "../../session/session-store.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { ChatOrchestrator } from "../chat-orchestrator.js";
import { makeTuiEventBus } from "../make-event-bus.js";
import { cloudGateFacts, stubRuntime } from "../rail-session-harness.js";
import type { TuiAction } from "../tui-action.js";
import { runSessionsTrash } from "./session-trash-command.js";

describe("Trash ordinals refer to the displayed snapshot", () => {
  let dir: string;
  let file: string;
  let store: SessionStore;
  let turnController: TurnController;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "atomic-agent-trash-ordinal-"));
    file = join(dir, "sessions.sqlite");
    store = new SessionStore({ dbFile: file });
    turnController = new TurnController();
    chat("alpha", "Alpha");
    chat("beta", "Beta");
    store.setSessionTrashed("alpha", true, 1_000);
  });

  afterEach(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function chat(id: string, title: string) {
    const state = createEmptySessionState({ id, workingDir: "/w", metadata: { title } });
    state.turns.push({ kind: "user", text: title, at: 1 });
    expect(store.save(state)).toBe(true);
    return state;
  }

  function trashBetaElsewhere() {
    const other = new SessionStore({ dbFile: file });
    try { expect(other.setSessionTrashed("beta", true, 2_000)).not.toBeNull(); }
    finally { other.close(); }
  }

  async function showList() {
    return await runSessionsTrash(store, { verb: "list" }, 3_000, { turnController });
  }

  it("restores the displayed Alpha or refuses, never the newly trashed Beta", async () => {
    const shown = await showList();
    expect(shown.text).toContain("1. Alpha");
    trashBetaElsewhere();
    const context = { turnController, listing: shown.listing };

    const out = await runSessionsTrash(store, { verb: "restore", target: "1" }, 4_000, context);

    expect(out.restoredId).not.toBe("beta");
    expect([undefined, "alpha"]).toContain(out.restoredId);
    expect(store.load("beta")?.metadata?.trashed).toBe(true);
    if (out.restoredId === "alpha") expect(store.load("alpha")?.metadata?.trashed).toBeUndefined();
  });

  it("refuses an ordinal when no list has been shown", async () => {
    const out = await runSessionsTrash(store, { verb: "restore", target: "1" }, 4_000, { turnController });

    expect(out.restoredId).toBeUndefined();
    expect(store.load("alpha")?.metadata?.trashed).toBe(true);
  });

  it("uses Beta as ordinal one after the user refreshes the displayed list", async () => {
    const original = await showList();
    expect(original.text).toContain("1. Alpha");
    trashBetaElsewhere();
    const refreshed = await showList();
    expect(refreshed.text).toContain("1. Beta");
    const context = { turnController, listing: refreshed.listing };

    const out = await runSessionsTrash(store, { verb: "restore", target: "1" }, 4_000, context);

    expect(out.restoredId).toBe("beta");
    expect(store.load("beta")?.metadata?.trashed).toBeUndefined();
    expect(store.load("alpha")?.metadata?.trashed).toBe(true);
  });

  it("never uses another chat view's displayed ordinal after switching back", async () => {
    chat("view-a", "View A");
    chat("view-b", "View B");
    const runtime = { ...stubRuntime([]), sessionStore: store, turnController };
    const bus = makeTuiEventBus();
    const actions: TuiAction[] = [];
    bus.subscribe(action => actions.push(action));
    const orchestrator = new ChatOrchestrator(runtime, bus, {
      maxSteps: 5, llamaUrl: "http://127.0.0.1:9931", readGateFacts: cloudGateFacts,
      sessionRailLayout: { read: () => ({ order: [], pinned: [] }), write: () => undefined },
    });
    orchestrator.switchSession("view-a");
    await orchestrator.sessionsTrash({ verb: "list" });
    expect(actions).toContainEqual(expect.objectContaining({ type: "system_message", text: expect.stringContaining("1. Alpha") }));
    trashBetaElsewhere();
    orchestrator.switchSession("view-b");
    await orchestrator.sessionsTrash({ verb: "list" });
    expect(actions).toContainEqual(expect.objectContaining({ type: "system_message", text: expect.stringContaining("1. Beta") }));
    orchestrator.switchSession("view-a");

    await orchestrator.sessionsTrash({ verb: "restore", target: "1" });

    expect(store.load("beta")?.metadata?.trashed).toBe(true);
    expect(actions).not.toContainEqual(expect.objectContaining({ type: "system_message", text: expect.stringContaining("Restored Beta") }));
  });
});
