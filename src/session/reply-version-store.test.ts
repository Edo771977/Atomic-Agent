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
    state.turns = [{ kind: "user", text: "Q", at: 1 }, { kind: "assistant_reply", text: "answer", at: 2 }];
    state.status = "completed";
    state.turnCount = 1;
    store.save(state);
    const rollback = store.editReplyVersions(state.id, () => true, { kind: "rollback", options: {}, revision: replyRevision(state) });
    expect(rollback.ok).toBe(true);
    const current = store.load(state.id)!;
    expect(current.turns).toEqual([]);
    expect(JSON.stringify(current)).not.toContain("answer");
    const list = store.listReplyVersions(state.id, () => true)!;
    expect(list.versions.map(v => v.answer)).toEqual(["answer"]);
    const ref = list.versions[0]!.ref;
    expect(store.editReplyVersions(state.id, () => true, { kind: "restore", revision: replyRevision(state), ref }).ok).toBe(false);
    expect(store.editReplyVersions(state.id, () => true, { kind: "restore", revision: list.revision, ref }).ok).toBe(true);
    expect(store.load(state.id)?.turns).toEqual(state.turns);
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
