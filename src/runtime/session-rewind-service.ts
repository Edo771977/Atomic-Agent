import { canKeepLastReply, replyRevision } from "../session/reply-version-store.js";
import { releasePrivacyVault } from "../privacy/index.js";
import type { ConversationTurn } from "../session/conversation-turn.js";
import { planRewind, type RewindRefusal } from "../session/session-rewind.js";
import { sessionBirthId, type SessionState } from "../session/session-state.js";
import {
  applyFileRestore, planFileRestore, restorePlanHash, uncoveredToolCalls,
  type FileNotRestorable, type FileRestoreResult,
} from "../tools/os/fs/fs-checkpoint-restore.js";
import { FileCheckpointStore, fileCheckpointsRoot, sha256Of } from "../tools/os/fs/fs-checkpoint-store.js";
import type { AgentRuntime } from "./runtime-contract.js";
import type { TurnOrigin } from "./turn-controller.js";

/** One implementation for HTTP and the local terminal. Ingress owns authority;
 * this service owns admission, fresh state, the ordinary turn lock and restore. */
export type RewindScope = "all" | "conversation" | "files";
export type SessionRewindRefusal = RewindRefusal | "session_not_found" | "restore_failed" | "plan_changed" | "skip_unknown" | "version_not_keepable";
export interface RewindOptions {
  keepBranch?: boolean;
  skip?: string[];
  acceptFailed?: boolean;
  expectPlanHash?: string;
  expectTranscriptRev?: string;
}
export interface RewindPreview {
  turnIndex: number;
  text: string;
  removed: { questions: number; replies: number };
  files: { path: string; action: "restore" | "delete"; error?: string; contentUnchecked?: boolean; contentUncheckedReason?: string }[];
  notRestorable: FileNotRestorable[];
  incomplete: boolean;
  skipped: string[];
  uncovered: { tool: string; count: number }[];
  filesOnly: true;
  planHash: string;
  transcriptRev: string;
}
export interface RewindOutcome extends FileRestoreResult {
  text: string;
  state: SessionState | null;
  notRestorable: FileNotRestorable[];
  incomplete: boolean;
  skipped: string[];
}
export type RewindResult<T> = { ok: true; value: T } | {
  ok: false; code: SessionRewindRefusal; partial?: true; value?: RewindOutcome; unknownSkip?: string[];
};
export interface SessionRewindDeps {
  sessionStore: Pick<AgentRuntime["sessionStore"], "load" | "save" | "clearTurnProgress">
    & Partial<Pick<AgentRuntime["sessionStore"], "editReplyVersions">>;
  turnController: Pick<AgentRuntime["turnController"], "isBusy" | "enqueue">;
  origin: TurnOrigin;
  cancelSessionCompaction(sessionId: string): boolean;
  checkpoints: Pick<FileCheckpointStore, "since" | "readCopy" | "dropSince">;
  /** Recheck the ingress's live authority and visibility on each loaded snapshot.
   * Omitted for the local operator; never makes HTTP tokens local operators. */
  canAccess?: (session: SessionState) => boolean;
}
export type SessionRewindRuntime = Pick<AgentRuntime, "sessionStore" | "config" | "turnController"> & {
  cancelSessionCompaction?: AgentRuntime["cancelSessionCompaction"];
};
export function sessionRewindDeps(runtime: SessionRewindRuntime, origin: TurnOrigin = "tui"): SessionRewindDeps {
  return {
    sessionStore: runtime.sessionStore, turnController: runtime.turnController, origin,
    cancelSessionCompaction: (id) => runtime.cancelSessionCompaction?.(id) ?? false,
    checkpoints: new FileCheckpointStore(fileCheckpointsRoot(runtime.config.paths.stateDir)),
  };
}

function admitted(deps: SessionRewindDeps, snapshot: SessionState): RewindResult<SessionState> {
  const current = deps.sessionStore.load(snapshot.id);
  if (current === null || deps.canAccess?.(current) === false) return { ok: false, code: "session_not_found" };
  if (sessionBirthId(current) !== sessionBirthId(snapshot)) return { ok: false, code: "point_mismatch" };
  return { ok: true, value: current };
}

export async function previewSessionRewind(
  deps: SessionRewindDeps, snapshot: SessionState, turnIndex: number, expectText?: string, options: RewindOptions = {},
): Promise<RewindResult<RewindPreview>> {
  const admission = admitted(deps, snapshot);
  if (!admission.ok) return admission;
  const session = admission.value;
  if (deps.turnController.isBusy(session.id)) return { ok: false, code: "turn_in_progress" };
  if (transcriptRev(session, turnIndex) !== transcriptRev(snapshot, turnIndex)) return { ok: false, code: "point_mismatch" };
  const plan = planRewind(session, turnIndex, expectText);
  if (!plan.ok) return plan;
  if (options.keepBranch && !canKeepLastReply(session, turnIndex)) return { ok: false, code: "version_not_keepable" };
  const files = await planFileRestore(deps.checkpoints, session.id, session.turns[turnIndex]!.at, { skip: options.skip, cwd: session.workingDir });
  if (files.unknownSkip.length > 0) return { ok: false, code: "skip_unknown", unknownSkip: files.unknownSkip };
  return { ok: true, value: {
    turnIndex, text: plan.text, removed: removedCounts(session.turns.slice(turnIndex)),
    files: files.items.map((item) => ({ path: item.path, action: item.action,
      ...(item.blocked !== undefined ? { error: item.blocked } : {}),
      ...(item.contentUnchecked ? { contentUnchecked: true, contentUncheckedReason: item.contentUncheckedReason } : {}),
    })),
    notRestorable: files.notRestorable, incomplete: files.incomplete, skipped: files.skipped,
    uncovered: uncoveredToolCalls(session.turns.slice(turnIndex)), filesOnly: true,
    planHash: hashOf(files, session, turnIndex, plan.text), transcriptRev: transcriptRev(session, turnIndex),
  } };
}

/** Replan under the same FIFO as runTurn. A stale/deleted/reborn chat cannot
 * be restored from a frontend snapshot; failed files keep chat and copies. */
export async function applySessionRewind(
  deps: SessionRewindDeps, snapshot: SessionState, turnIndex: number, scope: RewindScope,
  expectText?: string, options: RewindOptions = {},
): Promise<RewindResult<RewindOutcome>> {
  const admission = admitted(deps, snapshot);
  if (!admission.ok) return admission;
  const session = admission.value;
  const plan = planRewind(session, turnIndex, expectText);
  if (!plan.ok) return plan;
  if (transcriptRev(session, turnIndex) !== transcriptRev(snapshot, turnIndex)) return { ok: false, code: "point_mismatch" };
  if (options.keepBranch && (scope !== "conversation" || !canKeepLastReply(session, turnIndex))) {
    return { ok: false, code: "version_not_keepable" };
  }
  const at = session.turns[turnIndex]!.at;
  const initialRev = transcriptRev(session, turnIndex);
  // Preserve the fork's preflight and in-lock replan: a transiently blocked
  // file can become readable before the controller grants the lock.
  const preflight = await planFileRestore(deps.checkpoints, session.id, at, { skip: options.skip, cwd: session.workingDir });
  if (preflight.unknownSkip.length > 0) return { ok: false, code: "skip_unknown", unknownSkip: preflight.unknownSkip };
  // Checked and enqueued without an await: another turn cannot enter between.
  if (deps.turnController.isBusy(session.id)) return { ok: false, code: "turn_in_progress" };
  return deps.turnController.enqueue({ sessionId: session.id, origin: deps.origin, run: async () => {
    const loaded = admitted(deps, session);
    if (!loaded.ok) return loaded;
    const current = loaded.value;
    if (transcriptRev(current, turnIndex) !== initialRev) return { ok: false, code: "point_mismatch" };
    const before = planRewind(current, turnIndex, plan.text);
    if (!before.ok) return before;
    const files = await planFileRestore(deps.checkpoints, session.id, at, { skip: options.skip, cwd: current.workingDir });
    if (files.unknownSkip.length > 0) return { ok: false, code: "skip_unknown", unknownSkip: files.unknownSkip };
    if (options.expectPlanHash !== undefined && hashOf(files, current, turnIndex, plan.text) !== options.expectPlanHash) return { ok: false, code: "plan_changed" };
    const checkedRev = transcriptRev(current, turnIndex);
    if (options.expectTranscriptRev !== undefined && checkedRev !== options.expectTranscriptRev) return { ok: false, code: "plan_changed" };
    const restoreConversation = scope !== "files";
    const restoreFiles = scope !== "conversation";
    if (restoreConversation) deps.cancelSessionCompaction(session.id);
    const done = restoreFiles ? await applyFileRestore(deps.checkpoints, session.id, files) : { restored: [], deleted: [], failed: [] };
    const value: RewindOutcome = {
      text: plan.text, state: null, ...done, notRestorable: restoreFiles ? files.notRestorable : [],
      incomplete: restoreFiles && files.incomplete, skipped: restoreFiles ? files.skipped : [],
    };
    const partial = (code: SessionRewindRefusal): RewindResult<RewindOutcome> => ({ ok: false, code, partial: true, value });
    if (done.failed.length > 0 && options.acceptFailed !== true) return partial("restore_failed");
    // Another process may have changed the chat during IO. Recheck incarnation,
    // visibility, all transcript rows and status immediately before saving.
    const latest = admitted(deps, session);
    if (!latest.ok) return partial(latest.code === "session_not_found" ? "plan_changed" : latest.code);
    if (transcriptRev(latest.value, turnIndex) !== checkedRev) return partial("plan_changed");
    const final = planRewind(latest.value, turnIndex, plan.text);
    if (!final.ok) return partial(final.code);
    if (!restoreConversation) return { ok: true, value };
    // #341: save can reject a deleted/replaced birth. Never release its vault,
    // clear progress or drop the remaining recovery copies on that refusal.
    if (options.keepBranch) {
      const result = deps.sessionStore.editReplyVersions?.(session.id, deps.canAccess ?? (() => true), {
        kind: "keep-edit", revision: replyRevision(latest.value), options: { expectText: final.text },
      });
      if (!result?.ok) return { ok: false, code: result?.code === "turn_in_progress" ? "turn_in_progress" : "version_not_keepable" };
    } else if (!deps.sessionStore.save(final.state)) return partial("plan_changed");
    releasePrivacyVault(session.id);
    deps.sessionStore.clearTurnProgress(session.id);
    await deps.checkpoints.dropSince(session.id, at);
    return { ok: true, value: { ...value, state: final.state } };
  } });
}

function transcriptRev(chat: SessionState, turnIndex: number): string {
  return sha256Of(Buffer.from(JSON.stringify({ birth: sessionBirthId(chat), rows: chat.turns.length, after: chat.turns.slice(turnIndex) }), "utf8"));
}
function hashOf(files: Awaited<ReturnType<typeof planFileRestore>>, chat: SessionState, turnIndex: number, text: string): string {
  const priorQuestions = chat.turns.slice(0, turnIndex).filter((row) => row.kind === "user" && row.steered !== true).length;
  return restorePlanHash(files, { priorQuestions, expectText: text, transcriptRev: transcriptRev(chat, turnIndex) });
}
function removedCounts(rows: readonly ConversationTurn[]): { questions: number; replies: number } {
  return {
    questions: rows.filter((row) => row.kind === "user" && row.steered !== true).length,
    replies: rows.filter((row) => row.kind === "assistant_reply" && row.progressNote !== true && row.stopped !== true).length,
  };
}
