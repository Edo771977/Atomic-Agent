import { ModelError } from "../../llm/reliability/llm-failures.js";
import { snapshotModelCompletionFacts, type ModelCompletionFacts } from "../../llm/reliability/model-completion-facts.js";

/** How far down `cause` the facts are looked for. */
const MAX_CAUSE_DEPTH = 4;

/**
 * The completion facts of a `ModelError` (`ModelError.completion`) on
 * the error or its causes (ATO-2421): the turn-level wrapper of a second
 * empty reply keeps the first as its cause. Only the fixed fields are
 * copied, never anything else on the error.
 */
export function readCompletionFacts(error: unknown): ModelCompletionFacts | undefined {
  let current: unknown = error;
  try {
    for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
      if (typeof current !== "object" || current === null) return undefined;
      if (current instanceof ModelError) {
        const facts = snapshotModelCompletionFacts(Object.getOwnPropertyDescriptor(current, "completion")?.value);
        if (facts !== undefined) return facts;
      }
      const cause: unknown = Object.getOwnPropertyDescriptor(current, "cause")?.value;
      if (cause === current) break;
      current = cause;
    }
  } catch {
    // Accessors and proxies cannot turn an optional report tag into a failure.
  }
  return undefined;
}
