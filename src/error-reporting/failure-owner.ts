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

/**
 * A wrapper can carry a status while a different cause carries a body.
 * Read each response's status, URL and structured fields from one object.
 * Different destinations or statuses with their own URLs make ownership ambiguous.
 */
export function requestFailureOwner(err: unknown, status: number | undefined): FailureOwner | undefined {
  const unknownOwner = classifyFailureOwner(status, undefined, undefined, false);
  if (unknownOwner !== "unknown") return unknownOwner;
  let current = err;
  let origin: string | undefined;
  let owner: FailureOwner = "unknown";
  for (let depth = 0; depth < 5 && current !== null && typeof current === "object"; depth++) {
    const link = current as { url?: unknown; status?: unknown; body?: unknown; cause?: unknown };
    if (link.url !== undefined) {
      if (typeof link.url !== "string" || !/^https?:\/\//i.test(link.url) || /[\s\\]/u.test(link.url)) return "unknown";
      let url: URL;
      try { url = new URL(link.url); } catch { return "unknown"; }
      if (!["http:", "https:"].includes(url.protocol) || (origin !== undefined && origin !== url.origin)) return "unknown";
      origin = url.origin;
      if (link.status !== undefined && link.status !== status) return "unknown";
      if (link.status === status) {
        const body = link.body as { code?: unknown; type?: unknown; status?: unknown } | null;
        const code = typeof body?.code === "string" ? body.code : typeof body?.status === "string" ? body.status : undefined;
        const type = typeof body?.type === "string" ? body.type : undefined;
        const candidate = classifyFailureOwner(status, code, type, classifyTransportHost(url.href) === "known_cloud");
        if (candidate && candidate !== "unknown") {
          if (owner !== "unknown" && owner !== candidate) return "unknown";
          owner = candidate;
        }
      }
    }
    current = link.cause;
  }
  return current === null || typeof current !== "object" ? owner : "unknown";
}
