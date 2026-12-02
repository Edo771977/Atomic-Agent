import { createHash, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { ConversationTurn } from "./conversation-turn.js";
import { sessionBirthId, type SessionState } from "./session-state.js";
import { planLastTurnRollback, type LastTurnRollbackOptions, type LastTurnRollbackRefusal } from "./session-truncate.js";
import { READ_TAINT_METADATA_KEY } from "./stored-read-taint.js";

export const REPLY_VERSION_BYTES = 64 * 1024;
const SLOT_BYTES = 128 * 1024;
const SESSION_BYTES = 256 * 1024;
type PlainReply = { prompt: string; askedAt: number; answer: string; answeredAt: number; reasoning: string | null };
export type ReplyVersion = PlainReply & { ref: string; anchor: string; keptAt: number };
export type ReplyEdit = { kind: "rollback" | "keep-edit"; revision: string; options: LastTurnRollbackOptions }
  | { kind: "restore"; revision: string; ref: string };
export type ReplyEditResult = { ok: true; text: string } | { ok: false; code: LastTurnRollbackRefusal | "unavailable" | "version_changed" | "version_not_keepable" };
export type ReplyListing = { revision: string; versions: ReplyVersion[] };

function transcriptKey(state: SessionState, end: number): string {
  const hash = createHash("sha256");
  hash.update(JSON.stringify([state.id, sessionBirthId(state), state.workingDir, state.metadata[READ_TAINT_METADATA_KEY] ?? null]));
  for (let i = 0; i < end; i++) hash.update("\n").update(JSON.stringify(state.turns[i]));
  return hash.digest("hex");
}

export function replyRevision(state: SessionState): string {
  return createHash("sha256").update(transcriptKey(state, state.turns.length))
    .update(JSON.stringify([state.status, state.compaction ?? null])).digest("hex");
}

function timestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function plainPair(state: SessionState, index: number): PlainReply | null {
  const question = state.turns[index];
  const reply = state.turns[index + 1];
  if (state.turns.length !== index + 2 || state.status === "failed" || state.status === "stalled"
    || question?.kind !== "user" || reply?.kind !== "assistant_reply"
    || Object.keys(question).some(k => !["kind", "at", "text"].includes(k))
    || Object.keys(reply).some(k => !["kind", "at", "text", "reasoning"].includes(k))
    || !timestamp(question.at) || !timestamp(reply.at) || typeof question.text !== "string"
    || typeof reply.text !== "string" || !reply.text.trim()
    || (reply.reasoning !== undefined && typeof reply.reasoning !== "string")) return null;
  const bytes = Buffer.byteLength(question.text) + Buffer.byteLength(reply.text) + Buffer.byteLength(reply.reasoning ?? "");
  if (bytes > REPLY_VERSION_BYTES || [question.text, reply.text, reply.reasoning ?? ""].some(text => Buffer.from(text).toString() !== text)) return null;
  return { prompt: question.text, askedAt: question.at, answer: reply.text, answeredAt: reply.at, reasoning: reply.reasoning ?? null };
}

export function canKeepLastReply(state: SessionState, turnIndex: number): boolean {
  return plainPair(state, turnIndex) !== null;
}

const TABLE = "session_reply_versions";

function hasTable(db: Database.Database): boolean {
  return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(TABLE);
}

function prepareReplyVersions(db: Database.Database): void {
  if (hasTable(db)) return;
  db.exec(`CREATE TABLE IF NOT EXISTS ${TABLE} (
    ref TEXT PRIMARY KEY, session TEXT NOT NULL, birth TEXT NOT NULL, anchor TEXT NOT NULL,
    prompt TEXT NOT NULL, askedAt INTEGER NOT NULL, answer TEXT NOT NULL, answeredAt INTEGER NOT NULL,
    reasoning TEXT, keptAt INTEGER NOT NULL,
    bytes INTEGER GENERATED ALWAYS AS (length(CAST(prompt AS BLOB)) + length(CAST(answer AS BLOB)) + coalesce(length(CAST(reasoning AS BLOB)),0)) STORED,
    CHECK(bytes > 0 AND bytes <= ${REPLY_VERSION_BYTES}),
    CHECK(askedAt BETWEEN 0 AND 9007199254740991 AND answeredAt BETWEEN 0 AND 9007199254740991)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS reply_versions_by_birth ON ${TABLE}(session,birth,anchor);
  CREATE TRIGGER IF NOT EXISTS reply_versions_delete AFTER DELETE ON sessions BEGIN
    DELETE FROM ${TABLE} WHERE session=OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS reply_versions_birth AFTER UPDATE OF payload ON sessions
    WHEN EXISTS(SELECT 1 FROM ${TABLE} WHERE session=OLD.id)
      AND CASE WHEN NOT json_valid(NEW.payload) OR NOT json_valid(OLD.payload) THEN 1 ELSE
        json_type(NEW.payload,'$.incognito') IN ('object','array')
        OR json_extract(OLD.payload,'$.birthId') IS NOT json_extract(NEW.payload,'$.birthId')
      END
    BEGIN DELETE FROM ${TABLE} WHERE session=OLD.id; END;`);
}

function lastQuestion(state: SessionState): number {
  for (let i = state.turns.length - 1; i >= 0; i--) {
    const row = state.turns[i];
    if (row?.kind === "user" && !row.steered) return i;
  }
  return -1;
}

export function listStoredReplies(db: Database.Database, state: SessionState): ReplyListing {
  if (!hasTable(db)) return { revision: replyRevision(state), versions: [] };
  const last = lastQuestion(state);
  const versions = db.prepare(`SELECT ref, anchor, prompt, askedAt, answer, answeredAt, reasoning, keptAt
    FROM ${TABLE} WHERE session=? AND birth=? AND anchor IN (?,?) ORDER BY rowid DESC LIMIT 32`).all(
    state.id, sessionBirthId(state), transcriptKey(state, state.turns.length), last >= 0 ? transcriptKey(state, last) : "",
  ) as ReplyVersion[];
  return { revision: replyRevision(state), versions };
}

/** Evict complete variants. A clipped row cannot restore an exact answer. */
function keep(db: Database.Database, state: SessionState, start: number, pair: PlainReply): void {
  prepareReplyVersions(db);
  const birth = sessionBirthId(state);
  const anchor = transcriptKey(state, start);
  db.prepare(`INSERT INTO ${TABLE}(ref,session,birth,anchor,prompt,askedAt,answer,answeredAt,reasoning,keptAt)
    VALUES(@ref,@session,@birth,@anchor,@prompt,@askedAt,@answer,@answeredAt,@reasoning,@keptAt)`)
    .run({ ...pair, ref: randomUUID(), session: state.id, birth, anchor, keptAt: Date.now() });
  db.prepare(`DELETE FROM ${TABLE} WHERE rowid IN (SELECT rid FROM (
    SELECT rowid AS rid, row_number() OVER slot AS n, sum(bytes) OVER slot AS used
    FROM ${TABLE} WHERE session=? AND birth=? AND anchor=?
    WINDOW slot AS (ORDER BY rowid DESC ROWS UNBOUNDED PRECEDING)
  ) WHERE n>10 OR used>?)`).run(state.id, birth, anchor, SLOT_BYTES);
  db.prepare(`DELETE FROM ${TABLE} WHERE rowid IN (SELECT rid FROM (
    SELECT rowid AS rid, row_number() OVER allrows AS n, sum(bytes) OVER allrows AS used
    FROM ${TABLE} WHERE session=? AND birth=?
    WINDOW allrows AS (ORDER BY rowid DESC ROWS UNBOUNDED PRECEDING)
  ) WHERE n>32 OR used>?)`).run(state.id, birth, SESSION_BYTES);
}

/** Called only inside the same immediate transaction as the transcript save. */
export function editStoredReplies(db: Database.Database, state: SessionState, edit: ReplyEdit, retain: boolean):
  { ok: true; state: SessionState; text: string } | Exclude<ReplyEditResult, { ok: true }> {
  if (edit.revision !== replyRevision(state)) return { ok: false, code: "version_changed" };
  if (edit.kind !== "restore") {
    const plan = planLastTurnRollback(state, edit.options);
    if (!plan.ok) return plan;
    const pair = retain && plainPair(state, plan.start);
    if (edit.kind === "keep-edit" && !pair) return { ok: false, code: "version_not_keepable" };
    if (pair) keep(db, state, plan.start, pair);
    return { ok: true, state: plan.state, text: plan.text };
  }
  if (!retain) return { ok: false, code: "unavailable" };
  const entry = listStoredReplies(db, state).versions.find(item => item.ref === edit.ref);
  if (!entry) return { ok: false, code: "version_changed" };
  let base = state;
  if (entry.anchor !== transcriptKey(state, state.turns.length)) {
    const plan = planLastTurnRollback(state, {});
    if (!plan.ok) return plan;
    const pair = plainPair(state, plan.start);
    const question = state.turns[plan.start];
    const unanswered = state.turns.length === plan.start + 1 && question?.kind === "user"
      && Object.keys(question).every(k => ["kind", "at", "text"].includes(k));
    if ((!pair && !unanswered) || transcriptKey(state, plan.start) !== entry.anchor) return { ok: false, code: "version_not_keepable" };
    base = plan.state;
    db.prepare(`DELETE FROM ${TABLE} WHERE ref=?`).run(entry.ref);
    if (pair) keep(db, state, plan.start, pair);
  } else {
    db.prepare(`DELETE FROM ${TABLE} WHERE ref=?`).run(entry.ref);
  }
  const turns: ConversationTurn[] = [...base.turns,
    { kind: "user", text: entry.prompt, at: entry.askedAt },
    { kind: "assistant_reply", text: entry.answer, at: entry.answeredAt, ...(entry.reasoning !== null && { reasoning: entry.reasoning }) }];
  return { ok: true, state: { ...base, turns, status: "pending", lastError: null, updatedAt: Date.now(), turnCount: base.turnCount + 1,
    ...(base.macroTurnStarts !== undefined && { macroTurnStarts: [...base.macroTurnStarts, turns.length] }) }, text: entry.prompt };
}
