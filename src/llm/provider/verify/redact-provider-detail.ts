/**
 * What a provider said, made safe to put on a status line and in a log.
 *
 * Two rules, both learned the hard way from error bodies:
 *
 *  - Providers echo the offending credential back. The key we sent is
 *    therefore removed by exact match, and anything else shaped like an
 *    API key is removed by pattern — a proxy in front of the service can
 *    quote a *different* key than the one under test, and the exact
 *    match would sail straight past it.
 *  - The body itself is never reproduced whole. A verdict needs a
 *    sentence of evidence, not a provider's entire JSON, which on some
 *    gateways carries request echoes and upstream headers.
 */

/** Same cap the OpenAI HTTP layer uses when folding a body into an error. */
export const PROVIDER_DETAIL_MAX_LEN = 300;

/**
 * Vendor key shapes common enough to be worth removing on sight:
 * OpenAI-style `sk-…`, OpenRouter's `sk-or-…`, Google's `AIza…`, and a
 * bearer token quoted out of an echoed header. Deliberately narrow —
 * a pattern loose enough to catch every possible secret would redact
 * model ids and error codes along with them.
 */
const KEY_SHAPED = [
  /\bsk-[A-Za-z0-9_-]{6,}/g,
  /\bAIza[A-Za-z0-9_-]{10,}/g,
  /\bbearer\s+(?=[A-Za-z0-9._~+\/=-]{8,}(?![A-Za-z0-9._~+\/=-]))(?=[A-Za-z0-9._~+\/=-]*[0-9._~+\/=-])[A-Za-z0-9._~+\/=-]+/gi,
  /\bbearer\s+[A-Za-z]{24,}(?![A-Za-z0-9._~+\/=-])/gi,
];

const CREDENTIAL_LABEL = String.raw`(?:api[_-]?(?:key|token)|auth_token|access_token|refresh_token|id_token|tokens?|key|authorization|password|secret|credential)`;

const CREDENTIAL_FIELD = new RegExp(`^${CREDENTIAL_LABEL}$`, "i");
const MAX_ERROR_NODES = 1_024;

/** Compile once for this credential and reuse across every field of an error. */
export function createProviderRedactor(apiKey: string) {
  const lowerKey = apiKey.toLowerCase();
  const patterns: Array<[RegExp, string]> = [];
  if (apiKey.length > 0 && apiKey.length < 8) {
    const literal = apiKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Punctuation can close a sentence or quoted value without extending the
    // credential. Accept JSON-escaped quotes too, before the body is parsed.
    const quote = String.raw`(?:\\?['"\x60]|«|<|&lt;)`;
    const boundary = String.raw`(?:(?![A-Za-z0-9._~+/-])|(?=[_.,;:!?…\-)'"\]”’]+(?:\s|$|${quote}|[()[\]{}])))`;
    const plainLabel = apiKey.length <= 2 ? String.raw`(?!tokens?\b)${CREDENTIAL_LABEL}` : CREDENTIAL_LABEL;
    const context = String.raw`(?:\bbearer(?:\s*:\s*|\s+)|\b${CREDENTIAL_LABEL}${quote}?\s*[:=]\s*${quote}?(?:(?:Bearer|Basic)\s+)?|\bprovided\s*:\s*${quote}?|\b${plainLabel}\s+${quote}?|\b(?:invalid|expired|revoked|rejected)\s+tokens?\s+${quote}?)`;
    patterns.push([new RegExp(`(${context})${literal}(?:${boundary}|(?=-[A-Za-z][A-Za-z0-9_]*\\b))`, "gi"), "$1***"]);
    if (apiKey.length <= 2) {
      // Bare "token 1 of 3" and "token k-means" are ordinary prose. A tiny
      // value needs a closed value, punctuation, or an authentication status.
      const tokenEnd = String.raw`(?=\s*$|${quote}|[.,;:!?…)'"\]”’»>]|&gt;|(?:\s+|-)(?:expired|invalid|revoked|disabled|rotated|rejected)\b)`;
      patterns.push([new RegExp(`(\\btokens?\\s+${quote}?)${literal}(?:${boundary}|(?=-[A-Za-z][A-Za-z0-9_]*\\b))${tokenEnd}`, "gi"), "$1***"]);
    }
    if (apiKey.length > 2) {
      patterns.push([new RegExp(`(?<![A-Za-z0-9._~+/-])${literal}${boundary}`, "g"), "***"]);
    }
  }
  function detail(text: string, maxLen = PROVIDER_DETAIL_MAX_LEN): string {
    let out = text;
    // Most fields do not contain the key, even ignoring letter case.
    if (apiKey && text.toLowerCase().includes(lowerKey)) {
      if (apiKey.length >= 8) out = out.split(apiKey).join("***");
      else for (const [pattern, replacement] of patterns) out = out.replace(pattern, replacement);
    }
    for (const pattern of KEY_SHAPED) out = out.replace(pattern, "***");
    return out.slice(0, maxLen);
  }
  return { detail, error: (value: unknown) => redactError(value, detail) };
}

export function redactProviderDetail(
  detail: string,
  apiKey = "",
  maxLen: number = PROVIDER_DETAIL_MAX_LEN,
): string {
  return createProviderRedactor(apiKey).detail(detail, maxLen);
}

/** Preserve transport error types/errno while removing credentials from nested causes and stacks. */
export function redactProviderError(error: unknown, apiKey: string): unknown {
  return createProviderRedactor(apiKey).error(error);
}

function redactError(error: unknown, redact: (text: string, maxLen: number) => string): unknown {
  const seen = new WeakMap<object, object>();
  let nodes = 0;
  function visit(value: unknown, depth: number, field = ""): unknown {
    if (++nodes > MAX_ERROR_NODES) return undefined;
    if (typeof value === "string") {
      if (CREDENTIAL_FIELD.test(field)) {
        const prefix = `${field}=`;
        return redact(prefix + value, Number.POSITIVE_INFINITY).slice(prefix.length);
      }
      return redact(value, Number.POSITIVE_INFINITY);
    }
    if (value === null || typeof value !== "object") return value;
    if (depth > 12) return undefined;
    const previous = seen.get(value);
    if (previous) return previous;
    const copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value)) as object;
    seen.set(value, copy);
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
      if (nodes >= MAX_ERROR_NODES) break;
      if (!("value" in descriptor)) continue;
      Object.defineProperty(copy, redact(key, key.length), {
        ...descriptor, value: visit(descriptor.value, depth + 1, key),
      });
    }
    return copy;
  }
  return visit(error, 0);
}
