import { classifyTransportHost } from "./classify-transport-host.js";

export type FailureOwner = "person" | "ours" | "provider" | "unknown";

export function isFailureOwner(value: unknown): value is FailureOwner {
  return value === "person" || value === "ours" || value === "provider" || value === "unknown";
}

const ACCOUNT_CODES = new Set([
  "authentication_error", "permission_error", "insufficient_quota", "model_not_found",
  "rate_limit_error", "rate_limit_exceeded", "UNAUTHENTICATED", "PERMISSION_DENIED", "API_KEY_INVALID",
]);
const REQUEST_CODES = new Set([
  "context_length_exceeded", "unsupported_parameter", "unsupported_value", "invalid_parameter", "invalid_json_schema",
]);
const ACCOUNT_STATUSES = new Set([401, 402, 403, 404, 413, 429]);

/** Use a reviewed HTTP status or structured enum, never a provider's or user's prose. */
export function classifyFailureOwner(status: number | undefined, code: string | undefined, type: string | undefined, cloud: boolean): FailureOwner | undefined {
  if (status === undefined || !Number.isInteger(status) || status < 400 || status > 599) return undefined;
  if (status >= 500 || status === 408) return "provider";
  if (code && REQUEST_CODES.has(code)) return "ours";
  if (cloud && (ACCOUNT_STATUSES.has(status) || (code && ACCOUNT_CODES.has(code)) || (type && ACCOUNT_CODES.has(type)))) return "person";
  return "unknown";
}

/** A missing URL, a custom hostname or contradictory routing evidence cannot prove a cloud account. */
export function requestIsKnownCloud(err: unknown, status: number | undefined): boolean {
  if (status === undefined) return false;
  let current = err;
  let found = false;
  for (let depth = 0; depth < 5 && current !== null && typeof current === "object"; depth++) {
    const { url, status: responseStatus, cause } = current as { url?: unknown; status?: unknown; cause?: unknown };
    if (url !== undefined) {
      if (typeof url !== "string" || !/^https?:\/\//i.test(url) || classifyTransportHost(url) !== "known_cloud") return false;
      if (responseStatus !== undefined && responseStatus !== status) return false;
      if (responseStatus === status) found = true;
    }
    if (cause === current) return false;
    current = cause;
  }
  return found && (current === null || typeof current !== "object");
}
