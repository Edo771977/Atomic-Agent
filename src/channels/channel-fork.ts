import type { AgentRuntime } from "../runtime/runtime-contract.js";
import { forkTitle, planFork } from "../session/session-fork.js";
import { createEmptySessionState, withNewSessionBirth, type SessionState } from "../session/session-state.js";
import { READ_TAINT_METADATA_KEY } from "../session/stored-read-taint.js";
import { channelSendWithheld } from "./channel-egress.js";

type ForkRuntime = Pick<AgentRuntime, "sessionStore" | "turnController" | "offlineMode" | "channelSendRefusal">;

interface OwnerDm {
  birthId: string;
  id: number;
  threadId?: number;
}

function sameOrigin(source: SessionState, dm: OwnerDm): boolean {
  const stamp = source.metadata.telegramChat;
  if (source.birthId !== dm.birthId || source.metadata.telegramChannel !== true || !stamp || typeof stamp !== "object") return false;
  return "id" in stamp && stamp.id === dm.id && "type" in stamp && stamp.type === "private"
    && ("threadId" in stamp ? stamp.threadId : undefined) === dm.threadId;
}

export function parseForkPoint(raw: string | undefined, questions: number): number | null {
  const text = (raw ?? "").trim();
  if (!Number.isSafeInteger(questions) || questions < 1) return null;
  if (!text) return questions;
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= 1 && n <= questions ? n : null;
}

/** All admission and copying are synchronous, from one live SQLite snapshot. */
export function forkOwnerDm(runtime: ForkRuntime, sourceId: string | null, dm: OwnerDm, at?: string): SessionState | null {
  if (!sourceId || !runtime.channelSendRefusal || runtime.offlineMode?.isEnabled() !== false) return null;
  return runtime.sessionStore.forkVisibleSession(sourceId, (source) => {
    if (!sameOrigin(source, dm) || runtime.turnController.isBusy(source.id) || channelSendWithheld(runtime, source.id)()) return null;
    // A project gate decision or a worktree lifetime belongs to its original owner.
    if (source.project || source.projectRef || source.projectProblem || source.worktree || source.inheritedWorkspace || source.workspaceTrustDir) return null;
    const questions = source.turns.filter((row) => row.kind === "user" && row.steered !== true).length;
    const point = parseForkPoint(at, questions);
    if (point === null) return null;
    const plan = planFork(source, { priorQuestions: point - 1 });
    if (!plan.ok) return null;
    const state = withNewSessionBirth(plan.state);
    const metadata: Record<string, unknown> = {};
    for (const key of ["title", "forkedFrom", "llm", READ_TAINT_METADATA_KEY, "telegramChannel", "telegramChat"]) {
      if (Object.hasOwn(state.metadata, key)) metadata[key] = state.metadata[key];
    }
    if (point === questions) return { ...state, metadata };
    // A cached result, skill, plan or manual title can describe a later question.
    metadata.title = forkTitle({ ...state, metadata: {} });
    return {
      ...createEmptySessionState({ id: state.id, workingDir: state.workingDir, metadata }),
      status: state.status, turns: state.turns, turnCount: state.turnCount,
      ...(state.macroTurnStarts && { macroTurnStarts: state.macroTurnStarts }),
      ...(state.compaction && { compaction: state.compaction }),
    };
  });
}
