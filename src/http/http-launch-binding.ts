import { coreProcessIdentityState } from "../local-llm/core/core-process-identity.js";

/** Public metadata only; the credential remains a digest in http-tokens.json. */
export interface HttpLaunchBinding {
  readonly pid: number;
  readonly pidStartTimeMs: number;
  readonly serverPid: number;
}

export function isHttpLaunchBinding(value: unknown): value is HttpLaunchBinding {
  if (!value || typeof value !== "object") return false;
  const b = value as Record<string, unknown>;
  return Number.isSafeInteger(b.pid) && Number(b.pid) > 0 &&
    Number.isSafeInteger(b.serverPid) && Number(b.serverPid) > 0 &&
    typeof b.pidStartTimeMs === "number" && Number.isFinite(b.pidStartTimeMs) && b.pidStartTimeMs > 0;
}

export function isLiveHttpLaunch(binding: HttpLaunchBinding): boolean {
  return binding.serverPid === process.pid && coreProcessIdentityState(binding) === "same";
}

/** Independent of roles: future member routes never expand a launch credential. */
export const HTTP_LAUNCH_ROUTES: readonly string[] = [
  "GET /v1/models",
  "POST /v1/messages",
  "POST /v1/messages/count_tokens",
  "POST /v1/responses",
  "POST /v1/chat/completions",
  "POST /v1/chat/completions/{completion_id}/cancel",
];
