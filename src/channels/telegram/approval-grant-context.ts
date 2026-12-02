import type { ApprovalGate, ApprovalRequest } from "../../approval/index.js";
import { sessionBirthId, type SessionState } from "../../session/session-state.js";

/** Each pairing change creates a fresh binding, even when a previous numeric id returns. */
export interface TelegramApprovalOwner { readonly userId: number | null }

export function sameTelegramApprovalOwner(bound: TelegramApprovalOwner, live: TelegramApprovalOwner): boolean {
  return bound === live && bound.userId !== null && Number.isSafeInteger(bound.userId) && bound.userId > 0;
}

export function bindTelegramApprovalRoute(
  owner: TelegramApprovalOwner,
  liveOwner: () => TelegramApprovalOwner,
  bridgeIsCurrent: () => boolean,
): () => boolean {
  return () => sameTelegramApprovalOwner(owner, liveOwner()) && bridgeIsCurrent();
}

export interface TelegramGrantContextDeps {
  approvals: Pick<ApprovalGate, "pendingRequest" | "capturePendingGrantContext">;
  loadSession(id: string): SessionState | null;
  allowed(): boolean;
  routed(): boolean;
}

/** Host-only validity check, never authority supplied by callback data or a model.
 * A withheld/copied prompt cannot grant what the owning gate is really asking.
 */
export function captureTelegramGrantContext(deps: TelegramGrantContextDeps, request: ApprovalRequest): (() => boolean) | null {
  try {
    if (deps.approvals.pendingRequest(request.approvalId) !== request || !deps.allowed() || !deps.routed()) return null;
    const state = deps.loadSession(request.sessionId);
    if (state === null || state.id !== request.sessionId) return null;
    const birth = sessionBirthId(state);
    const current = deps.approvals.capturePendingGrantContext(request.approvalId);
    if (birth === "legacy" || current === null) return null;
    let retired = false;
    return () => {
      if (retired) return false;
      try {
        const stored = deps.loadSession(request.sessionId);
        if (current() && deps.approvals.pendingRequest(request.approvalId) === request && deps.allowed() && deps.routed()
          && stored !== null && stored.id === request.sessionId && sessionBirthId(stored) === birth) return true;
      } catch { /* Missing state or policy information cannot authorize a grant. */ }
      retired = true;
      return false;
    };
  } catch { return null; }
}
