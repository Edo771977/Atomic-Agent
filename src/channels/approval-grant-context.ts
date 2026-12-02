import type { ApprovalGate, ApprovalRequest } from "../approval/index.js";
import { channelSendWithheld, type ChannelSendCheck } from "./channel-egress.js";
import { sessionBirthId, type SessionState } from "../session/session-state.js";

export interface ChannelGrantContextDeps {
  approvals: Pick<ApprovalGate, "pendingRequest" | "capturePendingGrantContext">;
  loadSession(id: string): Pick<SessionState, "id" | "birthId"> | null;
  allowed(): boolean;
  routed(): boolean;
}

/** Host-only validity check, never authority supplied by callback data or a model.
 * A withheld/copied prompt cannot grant what the owning gate is really asking.
 */
export function captureChannelGrantContext(deps: ChannelGrantContextDeps, request: ApprovalRequest): (() => boolean) | null {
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

/** Keep remote multi-owner offers within the existing Teams card lifetime. */
export const CHANNEL_GRANT_TTL_MS = 6 * 60 * 60_000;

export function bindChannelSessionGrant(
  runtime: ChannelSendCheck & { sessionStore: { load: ChannelGrantContextDeps["loadSession"] } },
  approvals: ChannelGrantContextDeps["approvals"],
  sessionId: string,
  routed: () => boolean,
  now = Date.now,
): (request: ApprovalRequest) => (() => boolean) | null {
  return request => {
    if (request.sessionId !== sessionId) return null;
    const expires = now() + CHANNEL_GRANT_TTL_MS;
    return captureChannelGrantContext({
      approvals,
      loadSession: id => runtime.sessionStore.load(id),
      allowed: () => now() < expires && typeof runtime.channelSendRefusal === "function" && !channelSendWithheld(runtime, sessionId)(),
      routed,
    }, request);
  };
}
