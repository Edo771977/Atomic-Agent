import type { ScrubbedErrorEvent } from "./error-scrubber.js";

/** Only the trusted owner classification can suppress a turn report. A possible request-size bug stays visible. */
export function isPersonRefusal(event: ScrubbedErrorEvent): boolean {
  return event.source === "llm_failure" && event.failureOwner === "person" &&
    event.httpStatus !== 413 && event.upstreamErrorCode !== "content_policy_violation" && (event.upstreamReason !== "request_too_large" || event.httpStatus === 429);
}
