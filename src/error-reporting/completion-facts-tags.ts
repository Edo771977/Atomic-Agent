import { snapshotModelCompletionFacts, type ModelCompletionFacts } from "../llm/reliability/model-completion-facts.js";
import type { CompletionServerKind } from "../llm/provider/completion-types.js";

export type LlmCompletionFacts = ModelCompletionFacts;
export type ServerKind = CompletionServerKind;

/** Report-only tags from the failed completion and configured server kind. */
export function completionFactsTags(facts: unknown, serverKind: unknown): Record<string, string> {
  const tags: Record<string, string> = {};
  const snapshot = snapshotModelCompletionFacts(facts);
  if (snapshot !== undefined) {
    tags.finish_reason = snapshot.finishReason;
    tags.reasoning_present = snapshot.reasoningPresent ? "yes" : "no";
    tags.served_prompt_tokens = snapshot.promptTokens === 0 ? "unknown" : String(snapshot.promptTokens);
    tags.served_reply_tokens = snapshot.completionTokens === 0 ? "unknown" : String(snapshot.completionTokens);
  }
  if (serverKind !== undefined) {
    tags.server_kind = serverKind === "ollama" || serverKind === "llama_server" ? serverKind : "other";
  }
  return tags;
}
