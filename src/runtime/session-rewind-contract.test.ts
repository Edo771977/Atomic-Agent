import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptySessionState, type SessionState } from "../session/session-state.js";
import { FileCheckpointStore } from "../tools/os/fs/fs-checkpoint-store.js";
import { TurnController } from "./turn-controller.js";
import { applySessionRewind, previewSessionRewind, type SessionRewindDeps, type RewindScope } from "./session-rewind-service.js";

const hooks = vi.hoisted(() => ({ restore: null as null | (() => Promise<void>) }));
vi.mock("../tools/os/fs/fs-checkpoint-restore.js", async (original) => {
  const actual = await original<typeof import("../tools/os/fs/fs-checkpoint-restore.js")>();
  return { ...actual, applyFileRestore: async (...args: Parameters<typeof actual.applyFileRestore>) => {
    await hooks.restore?.();
    return actual.applyFileRestore(...args);
  } };
});

describe.each(["all", "conversation", "files"] as RewindScope[])("shared rewind contract: %s", (scope) => {
  let dir: string;
  let path: string;
  let chat: SessionState | null;
  let initial: SessionState;
  let deps: SessionRewindDeps;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "w171-contract-"));
    path = join(dir, "file.txt");
    initial = { ...createEmptySessionState({ id: "chat", workingDir: dir }), status: "completed", turnCount: 1,
      turns: [{ kind: "user", text: "change file", at: 100 }, { kind: "assistant_reply", text: "done", at: 120 }] };
    chat = initial;
    const checkpoints = new FileCheckpointStore(join(dir, "copies"), () => 110);
    writeFileSync(path, "before");
    await checkpoints.capture("chat", path, "os.fs.write");
    writeFileSync(path, "after");
    deps = { checkpoints, turnController: new TurnController(), origin: "tui",
      sessionStore: { load: () => chat, save: (state) => { chat = state; return true; }, clearTurnProgress: vi.fn() },
      cancelSessionCompaction: vi.fn(() => false) };
  });
  afterEach(() => { hooks.restore = null; rmSync(dir, { recursive: true, force: true }); });

  it("refuses an unavailable chat without trusting a frontend snapshot", async () => {
    chat = null;
    expect(await previewSessionRewind(deps, initial, 0)).toMatchObject({ ok: false, code: "session_not_found" });
    expect(await applySessionRewind(deps, initial, 0, scope)).toMatchObject({ ok: false, code: "session_not_found" });
    expect(readFileSync(path, "utf8")).toBe("after");
  });
  it("runs all mutations under the ordinary turn controller", async () => {
    let completed = false;
    let queued: Promise<void> | undefined;
    if (scope === "conversation") {
      deps.sessionStore.save = (state) => {
        expect(deps.turnController.isBusy("chat")).toBe(true);
        chat = state;
        return true;
      };
    } else hooks.restore = async () => {
      expect(deps.turnController.isBusy("chat")).toBe(true);
      queued = deps.turnController.enqueue({ sessionId: "chat", origin: "http", run: async () => { completed = true; } });
      await Promise.resolve();
      expect(completed).toBe(false);
    };
    const done = await applySessionRewind(deps, initial, 0, scope);
    expect(done.ok).toBe(true);
    await queued;
    if (scope !== "conversation") expect(completed).toBe(true);
  });
  it("binds every mode to both preview fingerprints before changing anything", async () => {
    const preview = await previewSessionRewind(deps, initial, 0);
    if (!preview.ok) throw new Error(preview.code);
    expect(preview.value).toMatchObject({ filesOnly: true, planHash: expect.any(String), transcriptRev: expect.any(String) });
    writeFileSync(path, "edited after preview");
    const done = await applySessionRewind(deps, initial, 0, scope, undefined, {
      expectPlanHash: preview.value.planHash, expectTranscriptRev: preview.value.transcriptRev,
    });
    expect(done).toMatchObject({ ok: false, code: "plan_changed" });
    expect(chat).toEqual(initial);
    expect(readFileSync(path, "utf8")).toBe("edited after preview");
  });
  it("binds conversation-only and files-only to transcript revisions too", async () => {
    const preview = await previewSessionRewind(deps, initial, 0);
    if (!preview.ok) throw new Error(preview.code);
    chat = { ...initial, turns: [...initial.turns, { kind: "assistant_reply", text: "late rewrite", at: 130 }] };
    const done = await applySessionRewind(deps, chat, 0, scope, undefined, { expectTranscriptRev: preview.value.transcriptRev });
    expect(done).toMatchObject({ ok: false, code: "plan_changed" });
    expect(readFileSync(path, "utf8")).toBe("after");
  });
  it("rejects a reused id even when its transcript is identical", async () => {
    chat = { ...initial, birthId: "replacement-birth" };
    expect(await applySessionRewind(deps, initial, 0, scope)).toMatchObject({ ok: false, code: "point_mismatch" });
    expect(readFileSync(path, "utf8")).toBe("after");
  });
  it("refuses an old HTTP preview after an identical transcript is reborn under the same id", async () => {
    const preview = await previewSessionRewind(deps, initial, 0);
    if (!preview.ok) throw new Error(preview.code);
    chat = { ...initial, birthId: "replacement-birth" };
    const done = await applySessionRewind(deps, chat, 0, scope, undefined, {
      expectPlanHash: preview.value.planHash, expectTranscriptRev: preview.value.transcriptRev,
    });
    expect(done).toMatchObject({ ok: false, code: "plan_changed" });
    expect(readFileSync(path, "utf8")).toBe("after");
  });
  it("does not claim success or drop copies when persistence rejects a stale birth", async () => {
    deps.sessionStore.save = vi.fn(() => false);
    const before = await deps.checkpoints.since("chat", 100);
    const done = await applySessionRewind(deps, initial, 0, scope);
    if (scope === "files") expect(done.ok).toBe(true);
    else {
      expect(done).toMatchObject({ ok: false, code: "plan_changed", partial: true });
      expect(await deps.checkpoints.since("chat", 100)).toEqual(before);
      expect(deps.sessionStore.clearTurnProgress).not.toHaveBeenCalled();
    }
  });
  it("preserves skipped files and reports the skip in every mode", async () => {
    const done = await applySessionRewind(deps, initial, 0, scope, undefined, { skip: [path] });
    expect(done.ok).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("after");
    if (done.ok && scope !== "conversation") expect(done.value.skipped).toEqual([path]);
  });
  it("reports corrupt copies and partial restores without cutting the chat or dropping copies", async () => {
    const before = await deps.checkpoints.since("chat", 100);
    const copy = before.entries.find((entry) => entry.file)?.file;
    expect(copy).toBeTruthy();
    // Same-size replacement must fail the stored content fingerprint.
    if (copy) writeFileSync(join(dir, "copies", "chat", copy), "CORRUP");
    const done = await applySessionRewind(deps, initial, 0, scope);
    if (scope === "conversation") expect(done.ok).toBe(true);
    else {
      expect(done).toMatchObject({ ok: false, code: "restore_failed", partial: true, value: { failed: [expect.objectContaining({ path })] } });
      expect(chat).toEqual(initial);
      expect(await deps.checkpoints.since("chat", 100)).toEqual(before);
      expect(readFileSync(path, "utf8")).toBe("after");
    }
  });
});
