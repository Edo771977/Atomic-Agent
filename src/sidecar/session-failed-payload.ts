import { findConstraintRefusal } from "../runtime/constraint-refusal.js";

/**
 * The `session_failed` event's payload. The error text is fixed and its
 * category is preserved; a per-folder refusal also carries the stable
 * `code` (`ATOMIC_AGENT_PROVIDER_NOT_ALLOWED` /
 * `ATOMIC_AGENT_EGRESS_NOT_ALLOWED`) and advice without local paths.
 * The original typed error stays inside the runtime.
 */
export function sessionFailedPayload(
  sessionId: string,
  error: Error,
  category: string,
  opts: { localModelConfigured: boolean },
): { sessionId: string; error: string; category: string; code?: string; advice?: string } {
  const base = { sessionId, error: "The request failed.", category };
  const constraint = findConstraintRefusal(error);
  if (constraint === null) return base;
  return {
    ...base,
    code: constraint.code,
    advice: opts.localModelConfigured
      ? "The session's provider or network policy refused this request; switch to local with ctrl+r or /runmode local, or ask the operator to review the policy."
      : "The session's provider or network policy refused this request; ask the operator to review the policy.",
  };
}
