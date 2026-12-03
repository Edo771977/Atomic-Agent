import { AsyncLocalStorage } from "node:async_hooks";
import { lstat, realpath, type FileHandle } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { frameUntrustedText } from "../tools/untrusted-tool-output.js";
import { estimateTokens } from "../prompt/token-budget.js";

interface SessionIdentity { id: string; birthId?: string; workingDir: string }
interface CallIdentity { guest?: boolean; sessionId: string; sessionBirthId?: string; workingDir: string }
export interface SelectedPathRule {
  readonly data: {readonly source: string; readonly patterns: readonly string[]; readonly body: string};
  matches(relativePath: string): boolean;
  admitObservation?(absolute: string): void;
}
export interface ReviewedPathRule {
  selection: SelectedPathRule;
  recheck(): void;
  attached: boolean;
  notifyMatch?: () => void;
}
interface ActiveRule extends ReviewedPathRule {
  scope: SessionIdentity;
  open: boolean;
  recheckObservation?: () => void;
}

const turns = new AsyncLocalStorage<ActiveRule>();

function notifyMatch(turn: ActiveRule): void {
  try { turn.notifyMatch?.(); } catch { /* Optional display cannot affect a completed file operation. */ }
}

export async function withReviewedPathRule<T>(scope: SessionIdentity, selection: SelectedPathRule,
  recheck: () => void, run: () => Promise<T>, attached = false, onMatch?: () => void): Promise<T> {
  const identity = {id:scope.id, ...(scope.birthId && {birthId:scope.birthId}), workingDir:scope.workingDir};
  const turn = {scope:identity, selection, recheck, attached, open:true, ...(onMatch && {notifyMatch:onMatch})};
  if (attached) notifyMatch(turn);
  try { return await turns.run(turn, run); }
  finally { turn.open = false; }
}

/** Only an eligible builtin call in the reviewed turn pays for descriptor verification. */
export function pathRuleObservation(ctx: CallIdentity, absolute: string) {
  const turn = turns.getStore();
  if (ctx.guest || !turn?.open || turn.attached || !ctx.sessionBirthId || ctx.sessionBirthId !== turn.scope.birthId ||
      ctx.sessionId !== turn.scope.id || ctx.workingDir !== turn.scope.workingDir) return undefined;
  const path = relative(ctx.workingDir, absolute);
  if (!path || path === ".." || path.startsWith(".." + sep) || isAbsolute(path) ||
      !turn.selection.matches(path.split(sep).join("/"))) return undefined;
  return async (handle: FileHandle) => {
    try {
      turn.selection.admitObservation?.(absolute);
      const file = await handle.stat({bigint:true});
      const named = await lstat(absolute,{bigint:true});
      if (!file.isFile() || !file.ino || file.nlink !== 1n || named.ino !== file.ino ||
          named.dev !== file.dev || relative(absolute, await realpath(absolute)) !== "") return undefined;
      return () => {
        if (turn.open && !turn.attached) {
          turn.recheckObservation = () => turn.selection.admitObservation?.(absolute);
          turn.attached = true;
          notifyMatch(turn);
        }
      };
    } catch { return undefined; }
  };
}

/** A complete data block or nothing; path-rule metadata never enters the conversation journal. */
export function reviewedRuleTail(session: SessionIdentity, window: number | null | undefined): string {
  const turn = turns.getStore();
  if (!turn?.open || !turn.attached || !session.birthId || session.id !== turn.scope.id ||
      session.birthId !== turn.scope.birthId || session.workingDir !== turn.scope.workingDir) return "";
  try { turn.recheck(); turn.recheckObservation?.(); } catch { return ""; }
  const text = renderReviewedRule(turn.selection.data);
  // ATO-2443: bound the approved block by the model window and the upstream absolute cap.
  const budget = Math.min(2048, Math.floor((window ?? 40960) * 0.05));
  return estimateTokens(text) <= budget ? text : "";
}

/** One representation for the private preview and the model-facing variable tail. */
export function renderReviewedRule(data: SelectedPathRule["data"]): string {
  return frameUntrustedText(JSON.stringify(data), "a path rule individually reviewed as data for this turn");
}
