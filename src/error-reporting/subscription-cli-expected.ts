/**
 * "The person's Claude Code or Codex account cannot serve this turn"
 * (ATO-2417).
 *
 * A signed-out or expired login (`SubscriptionCliAuthError`), a spent
 * usage or rate limit, and a plan that does not include the CLI
 * (`SubscriptionCliInvocationError` with `failureKind` `limit_reached`
 * or `plan_required`) are the account's state, not a defect: the turn
 * already ends with the CLI's own words and the next step ("run
 * `claude` and complete /login", "run `codex login`"). They reached
 * Sentry as one event per failed turn (CLI-K2, CLI-JQ), which buried
 * the failures that are ours. Same pattern as Atomic Chat not running
 * (ATO-1278) and a fusion stop (ATO-1677).
 *
 * A CLI that is not installed (`SubscriptionCliNotInstalledError`,
 * ATO-1679) is the person's setup too: spawn found no binary on PATH
 * (the agent's PATH already widened with the usual install folders) and
 * no `binPath` that exists, and the turn ends on the platform's install
 * command. It reached Sentry as CLI-HP, eleven events from Windows.
 *
 * Account states require the adapter to confirm a complete diagnostic.
 * Matched by name and by the fixed `failureKind` word in the
 * `cause` chain (the step hands the report a wrapper), so this module
 * takes no import from the LLM layer. Every other CLI failure (an exit
 * with an unknown reason or exit 127, a timeout, a spawn failure) still
 * reports.
 */
const AUTH_ERROR_NAME = "SubscriptionCliAuthError";
const NOT_INSTALLED_ERROR_NAME = "SubscriptionCliNotInstalledError";
const INVOCATION_ERROR_NAME = "SubscriptionCliInvocationError";

/** Mirror of the account-state kinds of `SubscriptionCliFailureKind`. */
const ACCOUNT_STATE_KINDS: ReadonlySet<string> = new Set([
  "limit_reached",
  "plan_required",
]);

/** Depth cap on the `cause` walk: a longer chain is a cycle. */
const MAX_CAUSE_DEPTH = 5;

/** True when `err` or its `cause` chain is an account state or a missing install of a subscription CLI. */
export function isExpectedSubscriptionCliFailure(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (typeof current !== "object" || current === null) return false;
    const { name, failureKind, accountStateConfirmed } = current as {
      name?: unknown;
      failureKind?: unknown;
      accountStateConfirmed?: unknown;
    };
    if (name === AUTH_ERROR_NAME) return accountStateConfirmed === true;
    if (name === NOT_INSTALLED_ERROR_NAME) return true;
    if (name === INVOCATION_ERROR_NAME) {
      return accountStateConfirmed === true && typeof failureKind === "string" && ACCOUNT_STATE_KINDS.has(failureKind);
    }
    const next = (current as { cause?: unknown }).cause;
    if (next === current) return false;
    current = next;
  }
  return false;
}
