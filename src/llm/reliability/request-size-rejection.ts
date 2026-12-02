import { httpErrorClassification, httpErrorClassificationInChain } from "../provider/openai/http-error-classification.js";
import { requestSizeEvidence } from "./request-size-evidence.js";
import { LlamaServerError } from "../llama-server-client.js";
import { OpenAiHttpError } from "../provider/openai/openai-http.js";
import { TransportError } from "./llm-failures.js";
import { readContextOverflowCounts, type ContextOverflowCounts } from "./context-overflow-counts.js";

/**
 * Did the provider refuse the request for its *size* — a 400 or 413
 * whose wording names the reply cap or the context length?
 *
 * Such a rejection is deterministic: the same request is too big for
 * this model, and it will be too big on the next link of the fallback
 * chain too (the local llama-server behind a cloud primary usually has
 * the smaller window). Two callers read it:
 *
 *  - `shouldAdvance` keeps the chain where it is, instead of falling
 *    over to a link that may not even be running and parking the turn
 *    on the outage wait.
 *  - The agent loop, when the rejected request was its own truncation
 *    retry with a raised cap, fails the turn with the truncation that
 *    started it — which names the knob — rather than with "rejected the
 *    request (400)".
 *
 * Wording is matched over the error's `cause` chain, because the chat
 * message (`humanizeOpenAiHttpError`) drops the provider's body text and
 * keeps it on the cause.
 */
export function isRequestSizeRejection(error: unknown): boolean {
  const status = statusOf(error);
  if (status !== 400 && status !== 413) return false;
  if (isStructuredNativeOverflow(error)) return true;
  return httpErrorClassificationInChain(error)?.size.rejected ?? requestSizeEvidence(status, messageChain(error)).rejected;
}

/**
 * Whether the rejection talks about the context window at all, as
 * opposed to the reply cap alone. Read by the size-rejection repack:
 * "max_tokens is too large … supports at most 16384 completion tokens"
 * is not fixed by a smaller prompt.
 */
export function requestSizeRejectionNamesContext(error: unknown): boolean {
  if (isStructuredNativeOverflow(error)) return true;
  return httpErrorClassificationInChain(error)?.size.namesContext ?? requestSizeEvidence(statusOf(error), messageChain(error)).namesContext;
}

function isStructuredNativeOverflow(error: unknown): boolean {
  return error instanceof LlamaServerError && error.midStream &&
    (error.status === 400 || error.status === 413) && error.body?.type === "exceed_context_size_error";
}

/**
 * The context window the rejection names, in tokens, or null.
 *
 * OpenAI: "This model's maximum context length is 8192 tokens. However,
 * you requested 9134 tokens". OpenRouter: "This endpoint's maximum
 * context length is 131072 tokens. However, you requested about 140000
 * tokens". Others: "context length of only 4096 tokens", "32768-token
 * context window". The number after "requested" is never the window.
 */
export function readContextLengthFromRejection(error: unknown): number | null {
  const classified = httpErrorClassificationInChain(error);
  if (classified !== undefined) return classified.size.contextLength;
  return requestSizeEvidence(statusOf(error), messageChain(error)).contextLength ?? readServerContextCounts(error).contextWindow ?? null;
}

/** Message token count classified before an SSE error's prose was discarded. */
export function readContextMessageTokensFromRejection(error: unknown): number | undefined {
  return httpErrorClassificationInChain(error)?.size.messageTokens;
}

/**
 * The counts a llama.cpp `exceed_context_size_error` body carries
 * (`n_ctx`, `n_prompt_tokens`), from the first link of the `cause`
 * chain that has them: a `LlamaServerError` keeps them on its parsed
 * body, an `OpenAiHttpError` (llama.cpp behind an OpenAI-compatible
 * entry) in its raw body text. Empty when no link has either.
 */
export function readServerContextCounts(error: unknown): ContextOverflowCounts {
  let current: unknown = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && current !== undefined && current !== null;
    depth += 1
  ) {
    const counts = httpErrorClassification(current)?.size.counts ?? (
      current instanceof LlamaServerError
        ? pickCounts(current.body)
        : current instanceof OpenAiHttpError && current.body !== undefined
          ? readContextOverflowCounts(current.body.text)
          : {});
    if (counts.contextWindow !== undefined || counts.promptTokens !== undefined) {
      return counts;
    }
    current = current instanceof Error ? (current as { cause?: unknown }).cause : undefined;
  }
  return {};
}

function pickCounts(body: ContextOverflowCounts | undefined): ContextOverflowCounts {
  if (body === undefined) return {};
  return {
    ...(body.contextWindow !== undefined ? { contextWindow: body.contextWindow } : {}),
    ...(body.promptTokens !== undefined ? { promptTokens: body.promptTokens } : {}),
  };
}

function statusOf(error: unknown): number | null | undefined {
  if (error instanceof OpenAiHttpError) return error.status;
  if (error instanceof LlamaServerError) return error.status;
  if (error instanceof TransportError) return error.status;
  return undefined;
}

/** Depth cap on the `cause` walk — longer is a cycle. */
const MAX_CAUSE_DEPTH = 5;

function messageChain(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && current !== undefined;
    depth += 1
  ) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = (current as { cause?: unknown }).cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return parts.join(" | ");
}
