import { knownSecretsFromEnv, maskSecrets } from "../../error-reporting/secret-detector.js";
import { neutraliseControlMarkers } from "../control-marker-guard.js";
import { frameUntrustedText } from "../untrusted-tool-output.js";
import { compressToolResult, type CompressedToolResult } from "../../compressor/result-compressor.js";
import type { ConversationTurn } from "../../session/conversation-turn.js";
import { validSessionCompaction } from "../../session/session-compaction.js";
import { sessionBirthId, type SessionState } from "../../session/session-state.js";
import { sessionIdError } from "../../session/session-id.js";
import type { ToolDefinition } from "../tool-registry.js";

export const CONVERSATION_HISTORY_TOOL = "conversation.history";

/** What the tool reads: the stored copy of the current session. */
export interface ConversationHistorySource {
  load(id: string): Pick<SessionState, "id" | "birthId" | "turns" | "compaction"> | null;
  /** Metadata only: authorize the owning birth before any transcript load. */
  getSessionUsageIdentity?(id: string): { birthId: string; incognito: boolean } | null;
}

export interface ConversationHistoryToolOptions {
  source: ConversationHistorySource;
  crossSession?: { visible(sessionId: string): boolean };
}

export const SEARCH_DEFAULT_LIMIT = 8;
export const SEARCH_MAX_LIMIT = 20;
export const SEARCH_MAX_TERMS = 8;
export const SEARCH_SNIPPET_CHARS = 240;
export const READ_DEFAULT_COUNT = 10;
export const READ_MAX_COUNT = 40;
/** One record is cut here, and the whole window here. */
export const RECORD_MAX_CHARS = 4000;
export const WINDOW_MAX_CHARS = 16_000;
const CALL_ARGS_MAX_CHARS = 400;
const HISTORY_SOURCE = "earlier records of this chat";
export const WINDOW_MAX_BYTES = 16_000;
export const SEARCH_MAX_QUERY_CHARS = 512;
export const SEARCH_MAX_QUERY_BYTES = 1024;
export const SCAN_MAX_RECORDS = 2000;
export const SESSION_MAX_RECORDS = 20_000;
const BOUNDARY_MAX_BYTES = 64_000;
const FIELD_MASK_MAX_BYTES = 64_000;
const defaultMask = (text: string) => maskSecrets(text, knownSecretsFromEnv());
type Mask = (text: string) => string;
/** Refuse an over-budget field whole, without emitting a potentially split credential. */
function maskedField(text: unknown, mask: Mask, onTruncate?: () => void): string {
  if (typeof text !== "string") return "[invalid stored field]";
  if (text.length > FIELD_MASK_MAX_BYTES || Buffer.byteLength(text) > FIELD_MASK_MAX_BYTES) {
    onTruncate?.();
    return "[field omitted: redaction budget]";
  }
  const masked = mask(text);
  const canonical = masked.replace(/\r\n/g, "\n");
  const protectedCanonical = mask(canonical);
  return protectedCanonical === canonical ? masked : protectedCanonical;
}


class ArgsError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * `conversation.history` (ATO-2261): find and reread the part of THIS
 * chat that a compaction already replaced with a summary. The summary
 * keeps the gist; this keeps the exact numbers, paths and tool output.
 *
 *   - `{ query, limit? }` word search over the compacted records only
 *     (user messages, replies, tool calls and tool results before
 *     `compaction.coveredThrough`). Each hit names its record index.
 *   - `{ from, count? }` reads records `from..from+count-1`, still only
 *     inside the compacted part, within {@link WINDOW_MAX_CHARS}.
 *
 * Only the calling session (`ctx.sessionId`) is ever read: there is no
 * session argument. Records after the boundary are already in context,
 * so they are never searched or shown. Read-only.
 *
 * Precedent: pi (p2) `history` tool (search up to the compaction
 * boundary, ranged read with a budget, own conversation only) and
 * Prime Agent `rlm.session.messages`.
 */
export function buildConversationHistoryTool(
  options: ConversationHistoryToolOptions,
): ToolDefinition {
  return {
    name: CONVERSATION_HISTORY_TOOL,
    description:
      "Search or reread the earlier part of this chat that was compacted into a summary. Pass `query` (plus optional `limit` 1..20) to find words in it, including tool calls and tool output; each hit gives a record number. Then pass `from` (plus optional `count` 1..40) to read records from there. Only this chat, only what the summary replaced.",
    readonly: true,
    untrustedOutput: HISTORY_SOURCE,
    untrustedOutputBudget: { maxBytes: WINDOW_MAX_BYTES, maxChars: WINDOW_MAX_CHARS },
    async run(rawArgs, ctx) {
      const mask = ctx.maskToolOutput ?? defaultMask;
      const birth = ctx.sessionBirthId;
      const admitted = () => options.crossSession?.visible(ctx.sessionId) !== false &&
        (options.source.getSessionUsageIdentity === undefined ||
          (typeof birth === "string" && options.source.getSessionUsageIdentity(ctx.sessionId)?.birthId === birth));
      try {
        ctx.signal.throwIfAborted();
        const reading = rawArgs.from !== undefined && rawArgs.from !== null;
        validateArgs(rawArgs, reading);
        if (typeof ctx.sessionId !== "string" || sessionIdError(ctx.sessionId) !== null || !admitted()) {
          return unavailable();
        }
        const state = options.source.load(ctx.sessionId);
        ctx.signal.throwIfAborted();
        if (state && (state.id !== ctx.sessionId || (birth !== undefined && sessionBirthId(state) !== birth))) return unavailable();
        if (state && (!Array.isArray(state.turns) || state.turns.length > SESSION_MAX_RECORDS)) {
          throw new ArgsError("budget", "this chat exceeds the bounded history record budget");
        }
        const boundary = state?.compaction?.coveredThrough;
        if (state && Number.isSafeInteger(boundary) && boundary! > 0 && boundary! <= state.turns.length && !boundedBoundary(state.turns[boundary! - 1])) {
          throw new ArgsError("budget", "the compaction boundary exceeds its validation budget");
        }
        const checkpoint = state ? validSessionCompaction(state) : null;
        if (!state || !checkpoint) {
          return result("(nothing in this chat has been compacted yet: all of it is still in your context)", { compacted: 0 }, mask);
        }
        const records = state.turns.slice(0, checkpoint.coveredThrough);
        const answer = reading ? await readRecords(records, rawArgs, ctx.signal, mask) : await searchRecords(records, rawArgs, ctx.signal, mask);
        return admitted() ? answer : unavailable();
      } catch (error) {
        if (error instanceof ArgsError) {
          return compressToolResult({
            tool: CONVERSATION_HISTORY_TOOL,
            status: "error",
            output: `validation: ${error.field}: ${error.message}`,
            details: { field: error.field, reason: error.message },
          });
        }
        throw error;
      }
    },
  };
}

/** Render only bounded text and a bounded JSON projection, never raw arguments. */
export function renderRecord(turn: ConversationTurn, mask: Mask = defaultMask, onTruncate?: () => void): string {
  const bounded = (text: string, limit: number) => {
    const kept = clip(text, limit, limit);
    if (kept !== text) onTruncate?.();
    return kept;
  };
  switch (turn.kind) {
    case "user": return `user: ${bounded(maskedField(turn.text, mask, onTruncate), RECORD_MAX_CHARS)}`;
    case "assistant_reply": return `agent: ${bounded(maskedField(turn.text, mask, onTruncate), RECORD_MAX_CHARS)}`;
    case "assistant_tool_call": return `call ${bounded(maskedField(turn.tool, mask, onTruncate), 100)} ${bounded(boundedArgs(turn.args, mask, onTruncate), CALL_ARGS_MAX_CHARS)}`;
    case "tool_result": {
      const status = turn.status === "ok" || turn.status === "error" ? turn.status : "unknown";
      return `result ${bounded(maskedField(turn.tool, mask, onTruncate), 100)} (${status}): ${bounded(maskedField(turn.summary, mask, onTruncate), RECORD_MAX_CHARS)}`;
    }
    default: return "";
  }
}

export function searchTerms(query: string): string[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length > 0);
  return [...new Set(terms)].slice(0, SEARCH_MAX_TERMS);
}

async function searchRecords(records: readonly ConversationTurn[], args: Record<string, unknown>, signal: AbortSignal, mask: Mask) {
  const terms = searchTerms(args.query as string);
  // Search-only normalization must precede every field/JSON/record cut.
  // Mask the original too: normalization must not destroy an exact secret match.
  const searchMask: Mask = text => mask(mask(text).replace(/\s+/g, " "));
  const limit = Math.min(coercePositiveInt(args.limit, "limit") ?? SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT);
  const scored: Array<{ index: number; score: number; text: string; at: number }> = [];
  const scanned = Math.min(records.length, SCAN_MAX_RECORDS);
  for (let index = 0; index < scanned; index++) {
    if (index % 32 === 0) await yieldForCancel(signal);
    const text = renderRecord(records[index]!, searchMask);
    const lower = text.toLowerCase();
    let score = 0; let at = -1;
    for (const term of terms) {
      const pos = lower.indexOf(term);
      if (pos < 0) continue;
      score++;
      if (at < 0 || pos < at) at = pos;
    }
    if (score > 0) {
      scored.push({ index, score, text, at });
      scored.sort((a, b) => b.score - a.score || a.index - b.index);
      if (scored.length > limit) scored.pop();
    }
  }
  signal.throwIfAborted();
  const lines: string[] = []; const hits: Array<{ index: number; score: number }> = [];
  let bytes = 0;
  for (const hit of scored) {
    const line = `#${hit.index} ${snippet(hit.text, hit.at, mask)}`;
    if (bytes + Buffer.byteLength(line) + 1 > WINDOW_MAX_BYTES - 512) break;
    bytes += Buffer.byteLength(line) + 1; lines.push(line); hits.push({ index: hit.index, score: hit.score });
  }
  const scanLimited = scanned < records.length;
  const note = scanLimited ? `\n(scan limited to records 0..${scanned - 1}; use from to read later records)` : "";
  const output = hits.length === 0
    ? `(no compacted record matched in the bounded text of records 0..${scanned - 1})${note}`
    : `${hits.length} match(es) in the compacted part of this chat, best first:\n${lines.join("\n")}\nRead around a hit with {"from":<n>}.${note}`;
  return result(output, { compacted: records.length, count: hits.length, hits, scanned, scanLimited }, mask);
}

async function readRecords(records: readonly ConversationTurn[], args: Record<string, unknown>, signal: AbortSignal, mask: Mask) {
  const from = coerceNonNegativeInt(args.from, "from") ?? 0;
  if (from >= records.length) throw new ArgsError("from", "from is outside the compacted part");
  const count = Math.min(coercePositiveInt(args.count, "count") ?? READ_DEFAULT_COUNT, READ_MAX_COUNT);
  const end = Math.min(records.length, from + count);
  const rendered: string[] = [];
  let clippedRecord = false;
  // Neutralization can expand markers. Apply it, then mask, before field cuts.
  const readMask: Mask = text => mask(neutraliseControlMarkers(mask(text)));
  const page = (rows: readonly string[], truncated: boolean): CompressedToolResult | null => {
    const to = from + rows.length;
    const more = to < records.length ? `\n(more: {"from":${to}}; records after ${records.length - 1} are already in your context)` : "";
    const output = maskedField(`compacted records ${from}..${to - 1} of 0..${records.length - 1}:\n${rows.join("\n")}${more}`, readMask);
    const framed = frameUntrustedText(output, HISTORY_SOURCE);
    if (framed.length > WINDOW_MAX_CHARS || Buffer.byteLength(framed) > WINDOW_MAX_BYTES) return null;
    // The generic compressor's tail selection could omit an admitted record.
    // This bounded page is already the complete summary, in transcript order.
    const answer: CompressedToolResult = { tool: CONVERSATION_HISTORY_TOOL, status: "ok", summary: output,
      details: { from, to, compacted: records.length, truncated }, truncated };
    Object.defineProperty(answer, "fullOutput", { value: output, enumerable: false });
    Object.defineProperty(answer, "fullOutputTruncated", { value: truncated, enumerable: false });
    return answer;
  };
  let answer = page(rendered, false)!;
  for (let i = from; i < end; i++) {
    if ((i - from) % 16 === 0) await yieldForCancel(signal);
    const text = maskedField(renderRecord(records[i]!, readMask, () => { clippedRecord = true; }), readMask);
    const kept = clip(text, RECORD_MAX_CHARS, RECORD_MAX_CHARS);
    clippedRecord ||= kept !== text;
    const candidate = page([...rendered, `#${i} ${kept}`], clippedRecord);
    if (!candidate) {
      answer = page(rendered, true)!;
      break;
    }
    rendered.push(`#${i} ${kept}`);
    answer = candidate;
  }
  signal.throwIfAborted();
  return answer;
}

function result(output: string, details: Record<string, unknown>, mask: Mask) {
  return compressToolResult({ tool: CONVERSATION_HISTORY_TOOL, status: "ok", output: clip(maskedField(output, mask), WINDOW_MAX_CHARS, WINDOW_MAX_BYTES), details },
    { maxSummaryLength: WINDOW_MAX_CHARS, maxTailLines: 400 });
}
function unavailable() {
  return compressToolResult({ tool: CONVERSATION_HISTORY_TOOL, status: "error", output: "History unavailable for this chat.", details: { reason: "unavailable" } });
}
function validateArgs(args: Record<string, unknown>, reading: boolean): void {
  if (reading) { coerceNonNegativeInt(args.from, "from"); coercePositiveInt(args.count, "count"); return; }
  if (typeof args.query !== "string") throw new ArgsError("query", "pass a non-empty query, or from to read");
  if (args.query.length > SEARCH_MAX_QUERY_CHARS || Buffer.byteLength(args.query) > SEARCH_MAX_QUERY_BYTES) throw new ArgsError("query", "query exceeds its character or UTF-8 byte budget");
  if (!args.query.trim()) throw new ArgsError("query", "pass a non-empty query, or from to read");
  coercePositiveInt(args.limit, "limit");
}
async function yieldForCancel(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted(); await new Promise<void>(resolve => setImmediate(resolve)); signal.throwIfAborted();
}

function snippet(text: string, at: number, mask: Mask): string {
  const flat = mask(text.replace(/\s+/g, " "));
  if (flat.length <= SEARCH_SNIPPET_CHARS) return flat;
  const start = Math.max(0, Math.min(at - SEARCH_SNIPPET_CHARS / 3, flat.length - SEARCH_SNIPPET_CHARS));
  const body = flat.slice(start, start + SEARCH_SNIPPET_CHARS);
  return `${start > 0 ? "…" : ""}${body}${start + SEARCH_SNIPPET_CHARS < flat.length ? "…" : ""}`;
}

/** Finite JSON projection: bounded nodes/depth/keys/strings; never calls an input toJSON. */
function boundedArgs(value: unknown, mask: Mask, onTruncate?: () => void): string {
  let nodes = 64; let remaining = 1200;
  const bounded = (text: string, chars: number, bytes: number) => {
    const kept = clip(text, chars, bytes);
    if (kept !== text) onTruncate?.();
    return kept;
  };
  function visit(item: unknown, depth: number): unknown {
    if (--nodes < 0 || remaining <= 0 || depth > 4) { onTruncate?.(); return "…"; }
    if (typeof item === "string") { const text = bounded(maskedField(item, mask, onTruncate), Math.min(remaining, 200), Math.min(remaining, 400)); remaining -= Buffer.byteLength(text); return text; }
    if (item === null || typeof item === "boolean" || typeof item === "number") return item;
    if (typeof item !== "object") return "[unsupported]";
    if (Array.isArray(item)) {
      if (item.length > 8) onTruncate?.();
      return item.slice(0, 8).map(child => visit(child, depth + 1));
    }
    const out: Record<string, unknown> = Object.create(null);
    let keys = 0;
    for (const key in item) {
      if (!Object.hasOwn(item, key)) continue;
      if (++keys > 8 || remaining <= 0 || nodes <= 0) { onTruncate?.(); break; }
      const short = bounded(maskedField(key, mask, onTruncate), 80, 128); remaining -= Buffer.byteLength(short);
      const field = Object.getOwnPropertyDescriptor(item, key);
      out[short] = field && "value" in field ? visit(field.value, depth + 1) : "[unreadable]";
    }
    return out;
  }
  return mask(JSON.stringify(visit(value, 0)));
}
/** Validate cost before the shared boundary hash serializes one complete record. */
function boundedBoundary(value: unknown): boolean {
  let nodes = 512; let bytes = 0;
  function visit(item: unknown, depth: number): boolean {
    if (--nodes < 0 || depth > 16 || bytes > BOUNDARY_MAX_BYTES) return false;
    if (typeof item === "string") {
      if (item.length > BOUNDARY_MAX_BYTES) return false;
      bytes += Buffer.byteLength(JSON.stringify(item)); return bytes <= BOUNDARY_MAX_BYTES;
    }
    if (item === null || typeof item === "boolean" || typeof item === "number" || item === undefined) { bytes += 24; return true; }
    if (typeof item !== "object") return false;
    let keys = 0;
    for (const key in item) {
      if (!Object.hasOwn(item, key)) continue;
      if (++keys > 64 || key.length > 256) return false;
      bytes += Buffer.byteLength(JSON.stringify(key)) + 4;
      const field = Object.getOwnPropertyDescriptor(item, key);
      if (!field || !("value" in field) || !visit(field.value, depth + 1)) return false;
    }
    return bytes <= BOUNDARY_MAX_BYTES;
  }
  return visit(value, 0);
}
function clip(text: string, maxChars: number, maxBytes = maxChars * 4): string {
  const out: string[] = []; let chars = 0; let bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (chars + char.length > maxChars - 1 || bytes + size > maxBytes - 3) break;
    out.push(char); chars += char.length; bytes += size;
  }
  return chars === text.length ? text : out.join("") + "…";
}

function coercePositiveInt(raw: unknown, field: string): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const value = typeof raw === "string" && /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : raw;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  throw new ArgsError(field, "must be a positive integer");
}

function coerceNonNegativeInt(raw: unknown, field: string): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const value = typeof raw === "string" && /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : raw;
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  throw new ArgsError(field, "must be a non-negative integer");
}
