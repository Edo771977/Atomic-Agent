/** Host-only, in-memory workspace write grants owned by one active turn. */
import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { isInside } from "./fanout-scope.js";
import type { ApprovalRequest } from "./approval-gate.js";
type WriteRequest = Pick<ApprovalRequest, "sessionId" | "tool" | "category" | "workdir" | "targetPaths" | "oneShot">;
interface TurnState { root: string | null; namedRoot: string; cancelled: boolean; granted: boolean; generation: number; signals: Map<AbortSignal, () => void> }
const WRITE_TOOLS = new Set(["os.fs.write", "os.fs.edit", "os.fs.patch", "os.fs.mkdir"]);
export const isTurnWriteTool = (tool: string): boolean => WRITE_TOOLS.has(tool);
export function canonicalTurnWritePath(path: string): string {
  if (!isAbsolute(path) || path.includes("\0") || (process.platform === "win32" && path.slice(2).includes(":"))) throw Error("Invalid write path");
  const absolute = resolve(path);
  let parent = absolute;
  for (;;) {
    try { return join(realpathSync.native(parent), relative(parent, absolute)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // ENOENT can mean a dangling link, not an ordinary missing target.
      // Refuse it rather than reconstructing a lexical path through its parent.
      try { if (lstatSync(parent).isSymbolicLink()) throw Error("Dangling write symlink"); }
      catch (probe) { if ((probe as NodeJS.ErrnoException).code !== "ENOENT") throw probe; }
      const next = dirname(parent); if (next === parent) throw error; parent = next;
    }
  }
}
export class TurnWriteGrants {
  private readonly turns = new Map<string, TurnState>();
  /** Preserve the previous state's identity and receipts under the owning FIFO. */
  isolate(sessionId: string): () => void {
    const previous = this.turns.get(sessionId); this.turns.delete(sessionId);
    return (restoreOriginal = true) => {
      this.turns.delete(sessionId);
      if (!previous) return;
      if (restoreOriginal) this.turns.set(sessionId, previous);
      else {
        previous.generation++; previous.granted = false;
        for (const [signal, listener] of previous.signals) signal.removeEventListener("abort", listener);
        previous.signals.clear();
      }
    };
  }
  begin(sessionId: string, root: string, signal?: AbortSignal): () => void {
    if (this.turns.has(sessionId)) throw Error("Write turn already active");
    let pinnedRoot: string | null;
    try { pinnedRoot = realpathSync.native(root); } catch { pinnedRoot = null; }
    const state: TurnState = { root: pinnedRoot, namedRoot: root, cancelled: false, granted: false, generation: 0, signals: new Map() };
    this.turns.set(sessionId, state); this.observeSignal(sessionId, signal);
    return () => {
      if (this.turns.get(sessionId) !== state) return;
      state.generation++; state.granted = false;
      for (const [signal, listener] of state.signals) signal.removeEventListener("abort", listener);
      state.signals.clear(); this.turns.delete(sessionId);
    };
  }
  active(sessionId: string): boolean { return this.turns.has(sessionId); }
  observeSignal(sessionId: string, signal?: AbortSignal): void {
    const state = this.turns.get(sessionId); if (!state || !signal || state.signals.has(signal)) return;
    if (signal.aborted) { state.cancelled = true; state.granted = false; state.generation++; return; }
    const abort = () => { state.cancelled = true; state.granted = false; state.generation++; };
    state.signals.set(signal, abort); signal.addEventListener("abort", abort, { once: true });
  }
  revoke(sessionId?: string): void {
    for (const [id, state] of this.turns) if (sessionId === undefined || id === sessionId) { state.granted = false; state.generation++; }
  }
  private eligible(request: WriteRequest, state: TurnState): boolean {
    if (state.cancelled || state.root === null || request.oneShot || request.category !== "fs_write_workspace" || !WRITE_TOOLS.has(request.tool) ||
      !request.workdir || !request.targetPaths?.length || [...state.signals.keys()].some(s => s.aborted)) return false;
    try {
      const root = state.root;
      return root === realpathSync.native(state.namedRoot) && root === realpathSync.native(request.workdir) && request.targetPaths.every(path => isInside(root, canonicalTurnWritePath(path)));
    } catch { return false; }
  }
  /** Called by the gate only after an explicit pending `grant: turn` decision. */
  canGrant(request: WriteRequest): boolean {
    const state = this.turns.get(request.sessionId);
    return !!state && this.eligible(request, state);
  }
  grant(request: WriteRequest): boolean {
    const state = this.turns.get(request.sessionId);
    if (!state || !this.eligible(request, state)) return false;
    state.generation++; state.granted = true; return true;
  }
  covers(request: WriteRequest): boolean {
    const state = this.turns.get(request.sessionId);
    return !!state?.granted && this.eligible(request, state);
  }
  /** A non-serializable validity check, rechecked after the dispatch approval await. */
  receipt(request: WriteRequest): () => boolean {
    const state = this.turns.get(request.sessionId), generation = state?.generation;
    const pinned = { ...request, targetPaths: request.targetPaths ? [...request.targetPaths] : undefined };
    return () => !!state && this.turns.get(request.sessionId) === state && state.generation === generation && this.covers(pinned);
  }
}
