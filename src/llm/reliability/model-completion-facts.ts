import type { CompletionResult, CompletionServerKind } from "../provider/completion-types.js";

const KNOWN_FINISH_REASONS = [
  "stop", "length", "tool_calls", "function_call", "content_filter", "error",
  "fabricated_transcript", "eos", "word", "limit",
] as const;
type KnownFinishReason = (typeof KNOWN_FINISH_REASONS)[number];
const FINISH_REASONS: ReadonlySet<string> = new Set(KNOWN_FINISH_REASONS);

/** The closed, report-only shape of a defective completion. */
export interface ModelCompletionFacts {
  readonly finishReason: KnownFinishReason | "none" | "other";
  readonly reasoningPresent: boolean;
  /** Zero means the provider supplied no usable count. */
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly serverKind?: CompletionServerKind;
}

function finishReasonOf(finishReason: unknown, stopType: unknown): ModelCompletionFacts["finishReason"] {
  const raw = finishReason ?? stopType;
  if (raw === undefined || raw === null || raw === "") return "none";
  if (typeof raw !== "string" || raw.length > 32) return "other";
  const word = raw.toLowerCase();
  return FINISH_REASONS.has(word) ? word as KnownFinishReason : "other";
}

function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function isServerKind(value: unknown): value is CompletionServerKind {
  return value === "ollama" || value === "llama_server" || value === "other";
}

/** Build the closed snapshot before it is attached to a ModelError. */
export function completionFactsOf(completion: CompletionResult): ModelCompletionFacts | undefined {
  try {
    const { finishReason, stopType, reasoningContent, usage, timing, servedServerKind } = completion;
    return {
      finishReason: finishReasonOf(finishReason, stopType),
      reasoningPresent: typeof reasoningContent === "string" && /\S/u.test(reasoningContent),
      promptTokens: tokenCount(usage?.promptTokens) || tokenCount(timing?.promptTokens),
      completionTokens: tokenCount(usage?.completionTokens) || tokenCount(timing?.predictedTokens),
      ...(isServerKind(servedServerKind) ? { serverKind: servedServerKind } : {}),
    };
  } catch {
    // A bad diagnostic field must leave the original model error intact.
    return undefined;
  }
}

/** Copy only fixed fields once when accepting a facts object at a boundary. */
export function snapshotModelCompletionFacts(value: unknown): ModelCompletionFacts | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const { finishReason, stopType, reasoningPresent, promptTokens, completionTokens, serverKind } = value as Record<string, unknown>;
    if (typeof reasoningPresent !== "boolean") return undefined;
    return {
      finishReason: finishReason === "none" ? "none" : finishReasonOf(finishReason, stopType),
      reasoningPresent,
      promptTokens: tokenCount(promptTokens),
      completionTokens: tokenCount(completionTokens),
      ...(isServerKind(serverKind) ? { serverKind } : {}),
    };
  } catch {
    return undefined;
  }
}
