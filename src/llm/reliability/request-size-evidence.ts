import { readContextOverflowCounts, type ContextOverflowCounts } from "./context-overflow-counts.js";

export interface RequestSizeEvidence {
  rejected: boolean;
  namesContext: boolean;
  contextLength: number | null;
  counts: ContextOverflowCounts;
  /** Tokens attributed to the input messages, excluding the reply reserve. */
  messageTokens?: number;
}

const committedOverflows = new WeakSet<Error>();

export function markCommittedContextOverflow(error: Error): void {
  committedOverflows.add(error);
}

/** Once a stream yielded output, context evidence is diagnostic only. */
export function isCommittedContextOverflow(error: unknown): boolean {
  let current = error;
  try {
    for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
      if (committedOverflows.has(current)) return true;
      current = Object.getOwnPropertyDescriptor(current, "cause")?.value;
    }
  } catch {
    // Leave the existing handling of an unreadable error intact.
  }
  return false;
}
const SIZE_FIELD = /max_tokens|max_completion_tokens|context[ _-]?(?:length|window|size)|tokens/i;
const SIZE_VERDICT = /too large|too long|too many|exceed|maximum|at most|greater than|limit|reduce/i;
const CONTEXT_LENGTH = [
  /maximum context length (?:is|of) (\d[\d,_]*) tokens/i,
  /context (?:length|window|size) (?:is|of|:)?\s*(?:only\s+)?(\d[\d,_]*)\s*tokens?/i,
  /(\d[\d,_]*)[- ]token context/i,
  /context (?:length|window|size)[^.\d]{0,40}?(\d[\d,_]*)/i,
];
/** Pure wire classification: retain numbers/booleans, never the provider's text. */
export function requestSizeEvidence(status: number | null | undefined, text: string): RequestSizeEvidence {
  const counts = readContextOverflowCounts(text);
  let contextLength: number | null = null;
  for (const pattern of CONTEXT_LENGTH) {
    const match = pattern.exec(text);
    const value = match ? Number.parseInt(match[1]!.replace(/[,_]/g, ""), 10) : NaN;
    if (Number.isFinite(value) && value > 0) { contextLength = value; break; }
  }
  return {
    rejected: (status === 400 || status === 413) && SIZE_FIELD.test(text) && SIZE_VERDICT.test(text),
    namesContext: /context[ _-]?(?:length|window|size)|\bcontext\b/i.test(text),
    contextLength: contextLength ?? counts.contextWindow ?? null,
    counts,
  };
}

/** Project only context-size evidence from an already parsed stream error. */
export function streamContextOverflowEvidence(
  status: number | null,
  record: Record<string, unknown>,
  message: string,
): RequestSizeEvidence | undefined {
  if (status !== 400 && status !== 413) return undefined;
  const text = message.slice(0, 16_384);
  const wording = requestSizeEvidence(status, text);
  if (record.type !== "exceed_context_size_error" && !(wording.rejected && wording.namesContext)) return undefined;
  const contextWindow = positiveSafeInteger(record.n_ctx);
  const promptTokens = positiveSafeInteger(record.n_prompt_tokens);
  const messageTokens = readMessageTokenCount(text);
  return {
    rejected: true,
    namesContext: true,
    contextLength: contextWindow ?? positiveSafeInteger(wording.contextLength) ?? null,
    ...(messageTokens === undefined ? {} : { messageTokens }),
    counts: {
      ...(contextWindow !== undefined ? { contextWindow } : {}),
      ...(promptTokens !== undefined ? { promptTokens } : {}),
    },
  };
}

/** "(1000 in the messages, …)" / "(130210 of text input, …)". */
export function readMessageTokenCount(text: string): number | undefined {
  const match = /\((\d[\d,_]*) (?:in the messages|of text input)/i.exec(text);
  if (match === null) return undefined;
  const count = Number.parseInt(match[1]!.replace(/[,_]/g, ""), 10);
  return Number.isSafeInteger(count) ? count : undefined;
}

function positiveSafeInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}
