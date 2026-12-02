import { buildPrompt } from "../prompt/build-prompt.js";
import { renderChatMarkdown } from "./chat-export.js";
import { normalizeSessionState } from "./normalize-session-state.js";
import { applySessionRewind, type SessionRewindDeps } from "../runtime/session-rewind-service.js";
import { FileCheckpointStore } from "../tools/os/fs/fs-checkpoint-store.js";
import { TurnController } from "../runtime/turn-controller.js";
import { expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEmptySessionState } from "./session-state.js";
import { SessionStore } from "./session-store.js";
import { replyRevision } from "./reply-version-store.js";

it("keeps a plain rolled-back answer outside the current payload and restores only its revision", () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-reply-"));
  const store = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    const state = createEmptySessionState({ id: "s1", workingDir: dir });
    state.turns = [{ kind: "user", text: "Q", at: 1 }, { kind: "assistant_reply", text: "answer-W162-fixture", at: 2 }];
    state.status = "completed";
    state.turnCount = 1;
    store.save(state);
    const prompts = (session: typeof state) => (["local", "cloud"] as const).map(mode => buildPrompt({
      session, toolDescriptors: [], skillCatalog: [], modelMode: { mode, source: "provider", providerId: "fixture", modelId: null },
      capabilities: { platform: "linux", arch: "x64", browserChannel: "chrome", workingDir: dir, hasClipboard: false,
        hasWmctrl: false, hasNotifications: false },
    }));
    const prefix = prompts(state).map(result => result.stablePrefix);
    const rollback = store.editReplyVersions(state.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(state) });
    expect(rollback.ok).toBe(true);
    const current = store.load(state.id)!;
    expect(current.turns).toEqual([]);
    expect(renderChatMarkdown(current)).not.toContain("answer-W162-fixture");
    const rolledPrompts = prompts(current);
    expect(rolledPrompts.map(result => result.stablePrefix)).toEqual(prefix);
    expect(rolledPrompts.every(result => !result.text.includes("answer-W162-fixture"))).toBe(true);
    expect(normalizeSessionState({ ...current, previousReplies: [{ text: "legacy" }], messageBranches: [] })).toEqual(current);
    expect(JSON.stringify(current)).not.toContain("answer-W162-fixture");
    const list = store.listReplyVersions(state.id, () => true)!;
    expect(list.versions.map(v => v.answer)).toEqual(["answer-W162-fixture"]);
    const ref = list.versions[0]!.ref;
    expect(store.editReplyVersions(state.id, () => true, { kind: "restore", revision: replyRevision(state), ref }).ok).toBe(false);
    expect(store.editReplyVersions(state.id, () => true, { kind: "restore", revision: list.revision, ref }).ok).toBe(true);
    expect(store.load(state.id)?.turns).toEqual(state.turns);
    expect(prompts(store.load(state.id)!).map(result => result.stablePrefix)).toEqual(prefix);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("skips oversized, annotated and private rows and purges the archived birth with its chat", () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-reply-bounds-"));
  const store = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    const seed = (id: string, answer: string) => {
      const state = createEmptySessionState({ id, workingDir: dir });
      state.status = "completed";
      state.turns = [{ kind: "user", text: "Q", at: 1 }, { kind: "assistant_reply", text: answer, at: 2 }];
      return state;
    };
    for (const [id, value] of [["large", "界".repeat(30000)], ["annotated", "answer"], ["private", "private"]]) {
      const s = seed(id!, value!);
      if (id === "annotated") Object.assign(s.turns[1]!, { hiddenField: "not retained" });
      if (id === "private") s.incognito = { owner: "fixture", since: 1 };
      store.save(s);
      expect(store.editReplyVersions(s.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(s) }).ok).toBe(true);
      expect(store.listReplyVersions(s.id, () => true)?.versions ?? []).toEqual([]);
    }
    const db = store.getDatabaseHandleForRetention();
    expect(db.prepare("SELECT name FROM sqlite_schema WHERE name='session_reply_versions'").get()).toBeUndefined();
    const ordinary = seed("ordinary", "prior");
    store.save(ordinary);
    expect(store.editReplyVersions(ordinary.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(ordinary) }).ok).toBe(true);
    expect(store.listReplyVersions(ordinary.id, () => false)).toBeNull();
    store.setSessionArchived(ordinary.id, true);
    expect(store.listReplyVersions(ordinary.id, () => true)).toBeNull();
    store.setSessionArchived(ordinary.id, false);
    expect(store.listReplyVersions(ordinary.id, () => true)?.versions).toHaveLength(1);
    store.delete(ordinary.id);
    expect(db.prepare("SELECT count(*) AS count FROM session_reply_versions").get()).toEqual({ count: 0 });
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("evicts whole versions under UTF-8 budgets and rejects a different birth or a foreign active turn", () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-reply-evict-"));
  const file = join(dir, "test.sqlite");
  const store = new SessionStore({ dbFile: file });
  const other = new SessionStore({ dbFile: file });
  try {
    const state = createEmptySessionState({ id: "s1", workingDir: dir });
    for (let index = 0; index < 14; index++) {
      state.turns = [{ kind: "user", text: "Q", at: index }, { kind: "assistant_reply", text: "界".repeat(18000), at: 20 }];
      state.status = "completed";
      store.save(state);
      expect(store.editReplyVersions(state.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(state) }).ok).toBe(true);
    }
    const listed = store.listReplyVersions(state.id, () => true)!;
    expect(listed.versions).toHaveLength(2);
    expect(listed.versions.map(row => row.askedAt)).toEqual([13, 12]);
    expect(listed.versions.every(row => row.answer === "界".repeat(18000))).toBe(true);
    const edit = { kind: "restore", revision: listed.revision, ref: listed.versions[0]!.ref } as const;
    expect(other.beginTurn(state.id)).toBe(true);
    expect(store.editReplyVersions(state.id, () => true, edit)).toEqual({ ok: false, code: "turn_in_progress" });
    other.releaseTurn(state.id, { status: "cancelled" });
    store.delete(state.id);
    store.save(createEmptySessionState({ id: state.id, workingDir: dir }));
    expect(store.editReplyVersions(state.id, () => true, edit).ok).toBe(false);
  } finally { other.close(); store.close(); rmSync(dir, { recursive: true, force: true }); }
});


it("keeps a plain last edit at the requested question and refuses deeper branch retention without dropping rows", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-reply-edit-"));
  const store = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    const state = createEmptySessionState({ id: "edit", workingDir: dir });
    state.turns = [{ kind: "user", text: "first", at: 1 }, { kind: "assistant_reply", text: "one", at: 2 },
      { kind: "user", text: "second", at: 3 }, { kind: "assistant_reply", text: "two", at: 4 }];
    state.turnCount = 2;
    state.macroTurnStarts = [2, 4];
    store.save(state);
    const deps: SessionRewindDeps = {
      sessionStore: store, origin: "http", turnController: new TurnController(),
      cancelSessionCompaction: () => false, checkpoints: new FileCheckpointStore(join(dir, "checkpoints")),
    };
    expect((await applySessionRewind(deps, state, 0, "conversation", "first", { keepBranch: true })).ok).toBe(false);
    expect(store.load(state.id)?.turns).toEqual(state.turns);
    expect((await applySessionRewind(deps, state, 2, "conversation", "second", { keepBranch: true })).ok).toBe(true);
    const listing = store.listReplyVersions(state.id, () => true)!;
    expect(listing.versions.map(v => v.answer)).toEqual(["two"]);
    const revised = store.load(state.id)!;
    revised.turns.push({ kind: "user", at: 5, text: "edited" }, { kind: "assistant_reply", at: 6, text: "edited answer" });
    store.save(revised);
    const versions = store.listReplyVersions(state.id, () => true)!;
    expect(store.editReplyVersions(state.id, () => true, { kind: "restore", revision: versions.revision, ref: versions.versions[0]!.ref }).ok).toBe(true);
    expect(store.load(state.id)?.turns).toEqual(state.turns);
    expect(store.listReplyVersions(state.id, () => true)?.versions.map(v => v.prompt)).toEqual(["edited"]);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
it("collects superseded prompt slots without clipping the remaining multibyte answer", () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-reply-cap-"));
  const store = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    const s = createEmptySessionState({ id: "many", workingDir: dir });
    for (let n = 0; n < 36; n++) {
      s.turns.push({ kind: "user", text: "prompt " + n, at: n }, { kind: "assistant_reply", text: "界".repeat(3000), at: n });
      store.save(s);
      expect(store.editReplyVersions(s.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(s) }).ok).toBe(true);
    }
    const stats = store.getDatabaseHandleForRetention().prepare("SELECT count(*) n, sum(bytes) bytes FROM session_reply_versions").get() as { n: number; bytes: number };
    expect(stats.bytes).toBeLessThanOrEqual(256 * 1024);
    expect(stats.n).toBe(1);
    expect(store.listReplyVersions(s.id, () => true)?.versions[0]?.answer).toBe("界".repeat(3000));
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
it("collects expired replies in inactive chats and refuses stale refs at the seven-day boundary", () => {
  const dir = mkdtempSync(join(tmpdir(), "reply-expiry-"));
  const file = join(dir, "test.sqlite");
  const store = new SessionStore({ dbFile: file });
  try {
    const s = createEmptySessionState({ id: "inactive", workingDir: dir });
    s.turns = [{ kind: "user", text: "Q", at: 1 }, { kind: "assistant_reply", text: "A", at: 2 }];
    store.save(s);
    store.editReplyVersions(s.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(s) });
    const listing = store.listReplyVersions(s.id, () => true)!;
    const db = store.getDatabaseHandleForRetention();
    db.prepare("UPDATE session_reply_versions SET keptAt=?").run(Date.now() - 7 * 86400000);
    expect(store.editReplyVersions(s.id, () => true, { kind: "restore", revision: listing.revision, ref: listing.versions[0]!.ref }).ok).toBe(false);
    const reopened = new SessionStore({ dbFile: file });
    try { expect(db.prepare("SELECT count(*) n FROM session_reply_versions").get()).toEqual({ n: 0 }); }
    finally { reopened.close(); }
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("physically removes an obsolete anchor once a later prompt has been saved", () => {
  const dir = mkdtempSync(join(tmpdir(), "reply-anchor-"));
  const store = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    const s = createEmptySessionState({ id: "chat", workingDir: dir });
    s.turns = [{ kind: "user", text: "Q", at: 1 }, { kind: "assistant_reply", text: "first", at: 2 }];
    store.save(s);
    store.editReplyVersions(s.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(s) });
    s.turns[1] = { kind: "assistant_reply", text: "second", at: 3 };
    store.save(s);
    expect(store.listReplyVersions(s.id, () => true)?.versions).toHaveLength(1);
    s.turns.push({ kind: "user", text: "next", at: 4 });
    store.save(s);
    const db = store.getDatabaseHandleForRetention();
    expect(db.prepare("SELECT count(*) n FROM session_reply_versions").get()).toEqual({ n: 0 });
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
it.each([[140, 10, 128], [76, 65530, 64]])("evicts whole oldest variants across %i ordinary chats (%i-byte answers)", (count, size, remaining) => {
  const dir = mkdtempSync(join(tmpdir(), "reply-global-"));
  const store = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    for (let n = 0; n < count; n++) {
      const s = createEmptySessionState({ id: String(n), workingDir: dir });
      s.turns = [{ kind: "user", text: "Q", at: 1 }, { kind: "assistant_reply", text: "x".repeat(size), at: 2 }];
      store.save(s);
      store.editReplyVersions(s.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(s) });
    }
    const stats = store.getDatabaseHandleForRetention().prepare("SELECT count(*) n,sum(bytes) total FROM session_reply_versions").get() as { n: number; total: number };
    expect(stats.n).toBe(remaining);
    expect(stats.total).toBeLessThanOrEqual(4 * 1024 ** 2);
    expect(store.listReplyVersions("0", () => true)?.versions).toEqual([]);
    expect(store.listReplyVersions(String(count - 1), () => true)?.versions[0]?.answer.length).toBe(size);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
it("listings with no expired rows remain readable under an unrelated writer, and legacy writes invalidate retained content", () => {
  const dir = mkdtempSync(join(tmpdir(), "reply-wal-"));
  const file = join(dir, "test.sqlite");
  const store = new SessionStore({ dbFile: file, busyTimeoutMs: 20 });
  const other = new SessionStore({ dbFile: file, busyTimeoutMs: 20 });
  try {
    const s = createEmptySessionState({ id: "ordinary", workingDir: dir });
    s.turns = [{ kind: "user", text: "Q", at: 1 }, { kind: "assistant_reply", text: "prior", at: 2 }];
    store.save(s);
    store.editReplyVersions(s.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(s) });
    const db = other.getDatabaseHandleForRetention();
    db.exec("BEGIN IMMEDIATE");
    try {
      expect(store.listReplyVersions("missing", () => true)).toBeNull();
      expect(store.listReplyVersions(s.id, () => true)?.versions).toHaveLength(1);
    } finally { db.exec("ROLLBACK"); }
    // A turn that ends before it writes a different transcript leaves the old answer selectable.
    expect(store.beginTurn(s.id)).toBe(true);
    store.releaseTurn(s.id, { status: "failed", lastError: "inert fixture ending" });
    expect(store.listReplyVersions(s.id, () => true)?.versions).toHaveLength(1);
    // Previous fork writers have no reply-retention transaction guard.
    db.prepare("UPDATE sessions SET payload=json_set(payload,'$.updatedAt',123) WHERE id=?").run(s.id);
    expect(db.prepare("SELECT count(*) n FROM session_reply_versions").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) n FROM reply_version_writes").get()).toEqual({ n: 0 });
    store.save(s);
    store.editReplyVersions(s.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(s) });
    db.prepare("UPDATE session_reply_versions SET keptAt=0").run();
    db.exec("BEGIN IMMEDIATE");
    try {
      expect(store.listReplyVersions(s.id, () => true)?.versions).toEqual([]);
      expect(db.prepare("SELECT count(*) n FROM session_reply_versions").get()).toEqual({ n: 1 });
    } finally { db.exec("ROLLBACK"); }
    expect(store.listReplyVersions(s.id, () => true)?.versions).toEqual([]);
    expect(db.prepare("SELECT count(*) n FROM session_reply_versions").get()).toEqual({ n: 0 });
  } finally { other.close(); store.close(); rmSync(dir, { recursive: true, force: true }); }
});

it("loads an unsupported embedded archive as a current-only transcript and strips it on the next save", () => {
  const dir = mkdtempSync(join(tmpdir(), "reply-embedded-"));
  const store = new SessionStore({ dbFile: join(dir, "test.sqlite") });
  try {
    const s = createEmptySessionState({ id: "legacy-json", workingDir: dir });
    s.turns = [{ kind: "user", text: "visible", at: 1 }];
    store.save(s);
    const db = store.getDatabaseHandleForRetention();
    db.prepare("UPDATE sessions SET payload=json_set(payload,'$.previousReplies',json(?),'$.messageBranches',json(?)) WHERE id=?")
      .run('[{"text":"embedded-only"}]', '[{"turns":[]}]', s.id);
    const loaded = store.load(s.id)!;
    expect(loaded.turns).toEqual(s.turns);
    expect(JSON.stringify(loaded)).not.toContain("embedded-only");
    expect(store.listReplyVersions(s.id, () => true)?.versions).toEqual([]);
    store.save(loaded);
    expect(db.prepare("SELECT json_type(payload,'$.previousReplies') a,json_type(payload,'$.messageBranches') b FROM sessions WHERE id=?").get(s.id)).toEqual({ a: null, b: null });
    expect(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='session_reply_versions'").get()).toBeUndefined();
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
