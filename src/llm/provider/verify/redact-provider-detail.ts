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
const KEY_SHAPED_HINT = /sk-|AIza|bearer/i;

const CREDENTIAL_LABEL = String.raw`(?:api[_-]?(?:key|token)|auth_token|access_token|refresh_token|id_token|tokens?|key|authorization|password|secret|credential)`;

const CREDENTIAL_FIELD = new RegExp(`^${CREDENTIAL_LABEL}$`, "i");
const MAX_ERROR_NODES = 1_024;
const MAX_JSON_SOURCE_CHARS = 65_536;
const MAX_JSON_SCAN_CHARS = 4 * MAX_JSON_SOURCE_CHARS;
const MAX_JSON_DECODE_DEPTH = 16;
const MAX_RESIDUAL_JSON_PASSES = 3;
const RESIDUAL_JSON_ESCAPE = /\\(?:[/\\]|u[0-9a-f]{4})/i;
const ERROR_FIELDS = ["message", "code", "status", "stack", "cause"];
const FUNCTION_WORDS = new Set(["is", "be"]);
interface JsonScanCache {
  matches: Map<string, Array<[number, number]>>;
  residualMatches: Map<string, Array<[number, number]>>;
  containers: Map<string, boolean>;
  strings: Map<string, { decoded: string; offsets: number[] }>;
}

function jsonScanCache(): JsonScanCache {
  return { matches: new Map(), residualMatches: new Map(), containers: new Map(), strings: new Map() };
}

/** Compile once for this credential and reuse across every field of an error. */
export function createProviderRedactor(apiKey: string) {
  const lowerKey = apiKey.toLowerCase();
  const bareTokenStatus = !FUNCTION_WORDS.has(lowerKey);
  const patterns: Array<[RegExp, string]> = [];
  if (apiKey.length > 0 && apiKey.length < 8) {
    const literal = apiKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Punctuation can close a sentence or quoted value without extending the
    // credential. Accept JSON-escaped quotes too, before the body is parsed.
    const quote = String.raw`(?:\\?['"\x60]|«|<|&lt;)`;
    const boundary = String.raw`(?:(?![A-Za-z0-9._~+/-])|(?=[_.,;:!?…\-)'"\]”’]+(?:\s|$|${quote}|[()[\]{}])))`;
    const tiny = apiKey.length <= 2;
    const plainLabel = tiny ? String.raw`(?:key|credential)` : CREDENTIAL_LABEL;
    const delimitedLabel = tiny ? String.raw`(?!tokens?\b)${CREDENTIAL_LABEL}` : CREDENTIAL_LABEL;
    const status = tiny ? String.raw`(?:revoked|expired|invalid|disabled|inactive|rotated|rejected)` : String.raw`(?:revoked|expired|invalid|disabled|inactive)`;
    const hyphen = String.raw`(?=-${status}\b)`;
    const context = String.raw`(?:\bbearer(?:\s*:\s*|\s+)${quote}?|\b${delimitedLabel}${quote}?\s*[:=]\s*${quote}?(?:(?:Bearer|Basic)\s+${quote}?)?|\bprovided\s*:\s*${quote}?|\b${plainLabel}\s+${quote}?|\b(?:invalid|expired|revoked|rejected)\s+tokens?\s+${quote}?)`;
    patterns.push([new RegExp(`(${context})${literal}(?:${boundary}|${hyphen})`, "gi"), "$1***"]);
    if (apiKey.length <= 2) {
      // "token k expired" is credential evidence, but "token is expired"
      // uses an English auxiliary. Decide that exception once for this key.
      const closed = String.raw`\s*$|${quote}|[.,;:!?…)'"\]”’»>]|&gt;`;
      const tokenEnd = String.raw`(?=${closed}|${bareTokenStatus ? "(?:\\s+|-)" : "-"}${status}\b)`;
      patterns.push([new RegExp(`(\\btokens?\\s+${quote}?)${literal}(?:${boundary}|${hyphen})${tokenEnd}`, "gi"), "$1***"]);
      // Delimiters retain the stronger legacy singular-token evidence.
      const delimited = String.raw`(?<![A-Za-z0-9_-])token${quote}?\s*[:=]\s*${quote}?`;
      patterns.push([new RegExp(`(${delimited})${literal}(?:${boundary}|${hyphen})(?=${closed}|(?:\\s+|-)${status}\\b)`, "gi"), "$1***"]);
    }
    if (apiKey.length > 2) {
      patterns.push([new RegExp(`(?<![A-Za-z0-9._~+/-])${literal}${boundary}`, "g"), "***"]);
    }
  }
  function ranges(text: string): Array<[number, number]> {
    const spans: Array<[number, number]> = [];
    // Most fields do not contain the key, even ignoring letter case.
    if (apiKey && text.toLowerCase().includes(lowerKey)) {
      if (apiKey.length >= 8) {
        for (let at = text.indexOf(apiKey); at !== -1; at = text.indexOf(apiKey, at + apiKey.length)) {
          spans.push([at, at + apiKey.length]);
        }
      } else {
        for (const [pattern, replacement] of patterns) {
          for (const match of text.matchAll(pattern)) {
            spans.push([match.index + (replacement === "$1***" ? match[1]!.length : 0), match.index + match[0].length]);
          }
        }
      }
    }
    for (const pattern of KEY_SHAPED_HINT.test(text) ? KEY_SHAPED : []) {
      const occupied = mergeRanges([...spans]);
      let cursor = 0;
      for (const match of text.matchAll(pattern)) {
        const end = match.index + match[0].length;
        // Known-key masking takes precedence, as in the sequential redactor:
        // it already interrupts a bearer/vendor-shaped token with "***".
        while (cursor < occupied.length && occupied[cursor]![1] <= match.index) cursor++;
        if (cursor === occupied.length || occupied[cursor]![0] >= end) spans.push([match.index, end]);
      }
    }
    return spans;
  }
  function detail(text: string, maxLen = PROVIDER_DETAIL_MAX_LEN): string {
    const masked = maskRanges(text, residualRanges(text, jsonScanCache()));
    return boundedDetail(masked, maxLen);
  }
  /** Bound already masked text; only the newly created cutoff needs matching. */
  function boundedDetail(masked: string, maxLen = PROVIDER_DETAIL_MAX_LEN): string {
    const bounded = masked.slice(0, maxLen);
    // Cutting ordinary text can create a closed credential context at the
    // boundary ("api_key: keyboard" -> "api_key: k"). Mask that context too.
    if (masked.length <= maxLen) return bounded;
    return maskRanges(bounded, cutoffRanges(bounded)).slice(0, maxLen);
  }
  function cutoffRanges(text: string, cache = jsonScanCache()): Array<[number, number]> {
    const spans = text.includes("\\") ? jsonRanges(text, { remaining: MAX_JSON_SCAN_CHARS }, 0, cache) : [...cachedRanges(text, cache)];
    if (text.includes("\\")) {
      // Also cover raw escaped fragments without an opening JSON quote.
      const { decoded, offsets } = decodeJsonString('"' + text, text.length + 1);
      for (const [start, end] of cachedRanges(decoded, cache)) spans.push([offsets[start]! - 1, offsets[end]! - 1]);
    }
    return spans;
  }
  function cachedRanges(text: string, cache: JsonScanCache): Array<[number, number]> {
    let found = cache.matches.get(text);
    if (found === undefined) {
      found = ranges(text);
      cache.matches.set(text, found);
    }
    return found;
  }
  function residualRanges(text: string, cache: JsonScanCache): Array<[number, number]> {
    if (!text.includes("\\")) return cachedRanges(text, cache);
    const previous = cache.residualMatches.get(text);
    if (previous !== undefined) return previous;
    const spans = [...cachedRanges(text, cache)];
    let decoded = text;
    let offsets: number[] | undefined;
    // Some gateways double-escape a credential inside an already decoded
    // string. Use at most three linear passes and compose source offsets;
    // matching must never change the provider's surrounding diagnostic bytes.
    for (let pass = 0; pass < MAX_RESIDUAL_JSON_PASSES && RESIDUAL_JSON_ESCAPE.test(decoded); pass++) {
      const next = decodeJsonString('"' + decoded, decoded.length + 1);
      if (next.decoded === decoded) break;
      const mapped: number[] = next.offsets.map(at => offsets ? offsets[at - 1]! : at - 1);
      offsets = mapped;
      decoded = next.decoded;
      for (const [start, end] of cachedRanges(decoded, cache)) spans.push([mapped[start]!, mapped[end]!]);
    }
    cache.residualMatches.set(text, spans);
    return spans;
  }
  function decodedRanges(text: string, cache: JsonScanCache, scansContainer = true): Array<[number, number]> {
    if (!text.includes("\\")) return cachedRanges(text, cache);
    // A valid nested JSON container is scanned token by token below. Decode
    // residual escapes only in its leaves, instead of remapping every layer.
    // Invalid containers still need tolerant matching over their whole text.
    if (scansContainer && /^\s*[\[{]/.test(text)) {
      let container = cache.containers.get(text);
      if (container === undefined) {
        try { JSON.parse(text); container = true; } catch { container = false; }
        cache.containers.set(text, container);
      }
      if (container) return cachedRanges(text, cache);
    }
    return residualRanges(text, cache);
  }
  function jsonRanges(text: string, budget: { remaining: number }, depth = 0, cache = jsonScanCache()): Array<[number, number]> {
    if (text.length > budget.remaining) {
      // Exhaustion alone must not destroy key-free diagnostic text.
      return sensitiveAfterUnescaping(text) ? [[0, text.length]] : [];
    }
    budget.remaining -= text.length;
    const spans = [...decodedRanges(text, cache)];
    let lastEnd = 0;
    let lastString = "";
    // Scan source tokens rather than reserializing a parsed object: numbers,
    // formatting and values beyond the object-visit/depth budgets stay intact.
    for (const { start, end, closed } of jsonStrings(text)) {
      const quoted = text.slice(start, end);
      const valueEnd = quoted.length - (closed ? 1 : 0);
      let decodedString = cache.strings.get(quoted);
      if (decodedString === undefined) {
        decodedString = decodeJsonString(quoted, valueEnd);
        cache.strings.set(quoted, decodedString);
      }
      const { decoded, offsets } = decodedString;
      let field = /^\s*:\s*$/.test(text.slice(lastEnd, start)) ? lastString : "";
      // Retain credential context when the field name itself was escaped
      // twice; container-wide residual decoding used to supply this context.
      for (let pass = 0; pass < MAX_RESIDUAL_JSON_PASSES && RESIDUAL_JSON_ESCAPE.test(field); pass++) {
        const { decoded: next } = decodeJsonString('"' + field, field.length + 1);
        if (next === field) break;
        field = next;
      }
      const prefix = CREDENTIAL_FIELD.test(field) ? credentialPrefix(field) : "";
      const nested = depth < MAX_JSON_DECODE_DEPTH && /^[\s]*[\[{]/.test(decoded);
      let hidden = decodedRanges(prefix + decoded, cache, nested);
      // OpenRouter raw bodies can themselves be JSON encoded inside a string.
      // Each additional encoded layer grows exponentially; 16 covers the
      // entire 64 KiB HTTP body while bounding arbitrary standalone callers.
      if (nested) {
        hidden = [...hidden];
        for (const [from, to] of jsonRanges(decoded, budget, depth + 1, cache)) {
          hidden.push([from + prefix.length, to + prefix.length]);
        }
      }
      if (hidden.length) {
        for (const [from, to] of hidden) {
          if (from < prefix.length) continue;
          spans.push([start + offsets[from - prefix.length]!, start + offsets[to - prefix.length]!]);
        }
      }
      lastEnd = end;
      lastString = decoded;
    }
    return spans;
  }
  function sensitiveAfterUnescaping(text: string): boolean {
    // A budget stop can occur before an encoded key has become literal.
    // Inspect successive spellings with bounded linear passes, preserving
    // the key-free fallback when decoding reaches a stable representation.
    for (let depth = 0; depth <= MAX_JSON_DECODE_DEPTH; depth++) {
      if ((apiKey && text.toLowerCase().includes(lowerKey)) || KEY_SHAPED.some(pattern => text.search(pattern) !== -1)) return true;
      if (depth === MAX_JSON_DECODE_DEPTH || !text.includes("\\")) break;
      const { decoded } = decodeJsonString('"' + text, text.length + 1);
      if (decoded === text) break;
      text = decoded;
    }
    return false;
  }
  function json(text: string, sourceEnd = text.length, suffix = ""): { text: string; preview: string } {
    const source = text.slice(0, MAX_JSON_SOURCE_CHARS);
    const tail = suffix.slice(0, MAX_JSON_SOURCE_CHARS);
    const boundary = Math.min(sourceEnd, source.length);
    // One scan supplies both the complete-source message and the bounded body
    // plus its complete decoded upstream tail. Map original source offsets,
    // never offsets measured after redaction has changed the string's length.
    const budget = { remaining: MAX_JSON_SCAN_CHARS };
    const cache = jsonScanCache();
    const spans = jsonRanges(source + tail, budget, 0, cache);
    // A dangling source quote must not absorb independently decoded upstream
    // JSON. Reuse the same work budget, but reset its lexical string state.
    if (tail) {
      for (const [start, end] of jsonRanges(tail, budget, 0, cache)) spans.push([source.length + start, source.length + end]);
    }
    const original: Array<[number, number]> = [];
    const preview: Array<[number, number]> = [];
    for (const [start, end] of spans) {
      if (start < source.length) original.push([start, Math.min(end, source.length)]);
      if (start < boundary) preview.push([start, Math.min(end, boundary)]);
      if (end > source.length) preview.push([boundary + Math.max(start - source.length, 0), boundary + end - source.length]);
    }
    // The body source was cut before detail(..., Infinity), so explicitly
    // check its new boundary, independently of a following upstream tail.
    // An existing match covering the cutoff already masks a long credential.
    // Rechecking it as a partial vendor shape would also hide "Bearer".
    // Short keys can instead become credential evidence only at the cutoff,
    // even when a longer vendor-shaped substring already crosses it.
    if (boundary < text.length && (apiKey.length < 8 || !original.some(([start, end]) => start < boundary && end >= boundary))) {
      preview.push(...cutoffRanges(source.slice(0, boundary), cache));
    }
    const maskedPreview = maskRanges(source.slice(0, boundary) + tail, preview);
    // Joining an independently decoded tail can create a credential context
    // across the seam. Source-only previews need no second matching pass.
    return {
      text: maskRanges(source, original),
      preview: tail ? maskRanges(maskedPreview, residualRanges(maskedPreview, cache)) : maskedPreview,
    };
  }
  return { detail, boundedDetail, json, error: (value: unknown) => redactError(value, detail) };
}

/** Consume each source character once, including an unterminated final string. */
function* jsonStrings(text: string): Generator<{ start: number; end: number; closed: boolean }> {
  let at = 0;
  while (at < text.length) {
    if (text[at++] !== '"') continue;
    const start = at - 1;
    let closed = false;
    while (at < text.length) {
      const char = text[at++];
      if (char === "\\") at = Math.min(at + 1, text.length);
      else if (char === '"') { closed = true; break; }
    }
    yield { start, end: at, closed };
  }
}

const JSON_ESCAPES: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };

/** Decode for matching only; rendering still uses unchanged source bytes.
 * Malformed escapes and raw control characters cannot abort credential checks.
 */
function decodeJsonString(quoted: string, valueEnd: number): { decoded: string; offsets: number[] } {
  const parts: string[] = [];
  const offsets: number[] = [];
  let at = 1;
  while (at < valueEnd) {
    offsets.push(at);
    let char = quoted[at++]!;
    if (char === "\\" && at < valueEnd) {
      const escaped = quoted[at++]!;
      if (escaped === "u" && at + 4 <= valueEnd && /^[0-9a-f]{4}$/i.test(quoted.slice(at, at + 4))) {
        char = String.fromCharCode(Number.parseInt(quoted.slice(at, at + 4), 16));
        at += 4;
      } else char = JSON_ESCAPES[escaped] ?? escaped;
    }
    parts.push(char);
  }
  offsets.push(valueEnd);
  return { decoded: parts.join(""), offsets };
}

function maskRanges(text: string, spans: Array<[number, number]>): string {
  if (!spans.length) return text;
  const merged = mergeRanges(spans);
  const parts: string[] = [];
  let at = 0;
  for (const [start, end] of merged) {
    parts.push(text.slice(at, start), "***");
    at = end;
  }
  parts.push(text.slice(at));
  return parts.join("");
}

function mergeRanges(spans: Array<[number, number]>): Array<[number, number]> {
  spans.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const span of spans) {
    const previous = merged.at(-1);
    if (previous && span[0] < previous[1]) previous[1] = Math.max(previous[1], span[1]);
    else merged.push([...span]);
  }
  return merged;
}

function credentialPrefix(field: string): string {
  // A structured token field is explicit credential evidence; prose such as
  // "tokens: 1 used" is not. Preserve the pre-#329 structured-token behavior.
  return `${field.toLowerCase() === "token" ? "credential" : field}=`;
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
        const prefix = credentialPrefix(field);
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
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const fields = Object.keys(descriptors);
    // Visit each error's diagnostic fields and cause before wide auxiliary
    // payloads can exhaust the shared budget. Cause depth remains bounded.
    const ordered = value instanceof Error ? [...ERROR_FIELDS, ...fields.filter(key => !ERROR_FIELDS.includes(key))]
      : fields.includes("cause") ? ["cause", ...fields.filter(key => key !== "cause")] : fields;
    for (const key of ordered) {
      if (nodes >= MAX_ERROR_NODES) break;
      const descriptor = descriptors[key];
      if (!descriptor) continue;
      if (!("value" in descriptor)) continue;
      Object.defineProperty(copy, redact(key, key.length), {
        ...descriptor, value: visit(descriptor.value, depth + 1, key),
      });
    }
    return copy;
  }
  return visit(error, 0);
}
