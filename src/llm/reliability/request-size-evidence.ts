import { readContextOverflowCounts, type ContextOverflowCounts } from "./context-overflow-counts.js";

export interface RequestSizeEvidence {
  rejected: boolean;
  namesContext: boolean;
  contextLength: number | null;
  counts: ContextOverflowCounts;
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
