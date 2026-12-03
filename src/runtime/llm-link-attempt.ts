import type { LlmStreamParams } from "../agent/step/step-contract.js";
import type {
  CompletionResult,
  CompletionRequest,
  CompletionServerKind,
  StreamChunk,
  ToolCallTransport,
} from "../llm/provider/completion-types.js";
import type { LlmProvider } from "../llm/provider/llm-provider.js";
import { primeStream, type PrimedStream } from "../llm/fallback/index.js";
import { resolveModelMode, type ResolvedModelMode } from "../llm/model-mode.js";
import type { RequestBudgetScope } from "./request-budget.js";
import { assertProviderAllowed, type ProviderPolicy } from "../llm/provider-policy.js";

/**
 * The seam's provider-policy wiring (issue #33): whether any folder is
 * constrained, and the policy of a session a background caller names by
 * id only (re-derived from that session's working folder).
 */
export interface SeamProviderPolicy {
  constraintsActive: () => boolean;
  policyForSession: (sessionId: string) => ProviderPolicy | undefined;
}

/**
 * The `{ provider, transport }` slice for one chosen link. `bootstrap`
 * resolves this from `resolveActiveLlmSlice(providerId)` per attempt so a
 * fallover to a different provider gets that provider's wire transport.
 */
export interface ResolvedLinkSlice {
  provider: LlmProvider;
  transport: ToolCallTransport;
  contextWindow?: number | null;
  serverKind?: CompletionServerKind;
}

/**
 * What one attempt needs from the seam: the link resolver plus the
 * optional warm-up hook. Kept as a subset of `FallbackSeamDeps` so the
 * attempt body is shared between the chain-picked path and the pinned
 * path without either knowing about the other.
 */
export interface LinkAttemptDeps {
  /**
   * `model`: the pinned link's per-turn chat model (ATO-1148,
   * `LlmStreamParams.model`); the slice then carries that model's copy
   * of the provider, which may have to be built first.
   */
  resolveSlice: (providerId: string, model?: string) => ResolvedLinkSlice | Promise<ResolvedLinkSlice>;
  prepareLink?: (providerId: string) => Promise<void>;
  requestBudget?: (providerId: string, request: CompletionRequest, provider: LlmProvider) => RequestBudgetScope | undefined;
  /** Absent: no folder is ever constrained at this seam (test rigs). */
  providerPolicy?: SeamProviderPolicy;
  /**
   * The model a chain-picked attempt asks `providerId` for on behalf of
   * `sessionId`: the session's fusion director's model when that link is
   * the director's (issue #37), so the turn primary runs the member, not
   * the entry's default model. Undefined: the entry's own model.
   */
  turnModel?: (sessionId: string | undefined, providerId: string) => string | undefined;
}

/**
 * Refuse, before the link is warmed and again once it is resolved, a
 * provider the calling folder does not allow. The second check is on
 * the provider the slice actually returned: `resolveSlice` maps an id it
 * does not hold to the active provider, so the asked id is not proof.
 */
function checkLink(deps: LinkAttemptDeps, providerId: string): void {
  assertProviderAllowed(providerId, {
    constraintsActive: deps.providerPolicy?.constraintsActive ?? (() => false),
  });
}

/**
 * Prompt text for the link that is about to serve this attempt. The main
 * `prompt` is built for the PRIMARY's transport; when the primary is
 * native-tools and the profile needs a reasoning prefill, the prompt was
 * built prefill-suppressed (issue #283) — but a grammar (llama-server)
 * link still expects the legacy prefill-carrying shape (its template and
 * GBNF prelude assume the open tag is pre-typed at the generation
 * point). `grammarPrompt` is the lazy variant the step executor provides
 * for exactly that fallover; absent (grammar primary, plain profile) the
 * shared prompt is already the right shape for the link.
 */
function promptFor(
  params: LlmStreamParams,
  transport: ToolCallTransport,
): string {
  return transport === "native_tools"
    ? params.prompt
    : (params.grammarPrompt?.() ?? params.prompt);
}

function nativeRequestFields(params: LlmStreamParams) {
  return {
    // The structured prompt goes to a native link only: a grammar link
    // renders the flat text through its own template and GBNF prelude.
    ...(params.messages ? { messages: params.messages } : {}),
    ...(params.tools ? { tools: params.tools } : {}),
    ...(params.toolWireNames ? { toolWireNames: params.toolWireNames } : {}),
    ...(params.toolChoice !== undefined
      ? { toolChoice: params.toolChoice }
      : {}),
    ...(params.parallelToolCalls !== undefined
      ? { parallelToolCalls: params.parallelToolCalls }
      : {}),
  };
}

function grammarRequestFields(params: LlmStreamParams) {
  return {
    grammar: params.grammar,
    slotId: params.slotId,
    // An explicit flag wins: the main loop's first request is a pending
    // `-1` that still wants `cache_prompt` (llama-server then picks the
    // slot by prefix similarity and keeps the prompt). A side call on
    // `-1` says nothing and gets no caching, as before (F13).
    cachePrompt: params.cachePrompt ?? params.slotId >= 0,
    // A grammar link that can honour a Structured Outputs envelope
    // (the subscription CLIs stage it as `--json-schema`) still gets
    // it; llama-server ignores it in favour of the grammar.
    ...(params.responseFormat
      ? { responseFormat: params.responseFormat }
      : {}),
    // The prefix/tail split for a link that renders through the model's
    // own template (F31). Built by the step executor only when the
    // primary is a grammar link, so it always matches `params.prompt`.
    ...(params.chat ? { chat: params.chat } : {}),
    // A thinking profile's lifted reply cap (ATO-1031), for a grammar
    // link only and only when the request names no cap of its own.
    ...(typeof params.localReplyCap === "number" &&
    typeof params.maxTokens !== "number"
      ? { maxTokens: params.localReplyCap }
      : {}),
    // How far the prompt got before the first token (ATO-1027); only a
    // llama-server stream reports it.
    ...(params.onPromptProgress
      ? { onPromptProgress: params.onPromptProgress }
      : {}),
  };
}

/**
 * The turn's own settings, forwarded on both transports: the output
 * ceiling caps llama-server's `n_predict` as much as a cloud
 * `max_tokens`, and the effort is mapped (or dropped) per provider.
 */
function turnRequestFields(params: LlmStreamParams) {
  return {
    ...(params.budgetOwnerSessionId === undefined ? {} : { budgetOwnerSessionId: params.budgetOwnerSessionId }),
    ...(params.finalReport === true ? { finalReport: true } : {}),
    ...(params.contextBudget ? { contextBudget: params.contextBudget } : {}),
    ...(typeof params.maxOutputTokens === "number"
      ? { maxOutputTokens: params.maxOutputTokens }
      : {}),
    ...(params.reasoningEffort !== undefined
      ? { reasoningEffort: params.reasoningEffort }
      : {}),
    ...(params.reasoningOverride !== undefined
      ? { reasoningOverride: params.reasoningOverride }
      : {}),
    ...(params.requestTimeoutMs !== undefined
      ? { requestTimeoutMs: params.requestTimeoutMs }
      : {}),
    ...(params.disableThinking ? { disableThinking: true } : {}),
    ...(typeof params.temperature === "number"
      ? { temperature: params.temperature }
      : {}),
  };
}

/**
 * One unary attempt against `providerId`: warm the link, resolve its
 * transport, send the request in that transport's shape. Returns the
 * raw result plus the transport that served it; the caller stamps
 * `servedTransport` and folds usage.
 */
export async function completeOnLink(
  deps: LinkAttemptDeps,
  params: LlmStreamParams,
  providerId: string,
): Promise<{ result: CompletionResult; transport: ToolCallTransport; visionModelMode?: ResolvedModelMode; serverKind?: CompletionServerKind }> {
  checkLink(deps, providerId);
  await deps.prepareLink?.(providerId);
  const requestedModel = linkModel(deps, params, providerId);
  const { provider, transport, contextWindow, serverKind } = await deps.resolveSlice(providerId, requestedModel);
  checkLink(deps, provider.id);
  const visionModelMode = resolveVisionModelMode(deps, params, providerId, provider);
  params = prepareParams(params, providerId, transport, contextWindow);
  const base = {
    prompt: promptFor(params, transport),
    ...(params.modelModePolicy ? { modelMode: resolveModelMode(params.modelModePolicy, providerId) } : {}),
    sessionId: params.sessionId,
    ...(typeof params.maxTokens === "number"
      ? { maxTokens: params.maxTokens }
      : {}),
    ...turnRequestFields(params),
    ...(serverKind === "llama_server" && requestedModel !== undefined ? { localSamplingModelId: requestedModel } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  };
  const request: CompletionRequest =
    transport === "native_tools"
      ? {
          ...base,
          ...nativeRequestFields(params),
          // Cloud sub-runners forward a `responseFormat` JSON-Schema
          // envelope; the main agent loop never sets it (it uses
          // `tools`), so this branch is a no-op there.
          ...(params.responseFormat
            ? { responseFormat: params.responseFormat }
            : {}),
        }
      : { ...base, ...grammarRequestFields(params) };
  const scope = deps.requestBudget?.(providerId, request, provider);
  if (scope !== undefined) { request.requestBudget = scope; request.signal = scope.signal ?? request.signal; }
  let result: CompletionResult | undefined;
  try {
    result = await provider.complete(request);
    notifyTransportCompleted(params);
    return { result, transport, serverKind, ...(visionModelMode ? { visionModelMode } : {}) };
  } finally {
    scope?.finish(result);
  }
}

/**
 * One streaming attempt against `providerId`, primed to its first chunk
 * so a failure to OPEN the stream surfaces here (and can advance the
 * chain) while a live stream is never restarted.
 */
export async function openStreamOnLink(
  deps: LinkAttemptDeps,
  params: LlmStreamParams,
  providerId: string,
): Promise<{
  primed: PrimedStream<StreamChunk, CompletionResult>;
  transport: ToolCallTransport;
  visionModelMode?: ResolvedModelMode;
  serverKind?: CompletionServerKind;
}> {
  checkLink(deps, providerId);
  await deps.prepareLink?.(providerId);
  const requestedModel = linkModel(deps, params, providerId);
  const { provider, transport, contextWindow, serverKind } = await deps.resolveSlice(providerId, requestedModel);
  checkLink(deps, provider.id);
  const visionModelMode = resolveVisionModelMode(deps, params, providerId, provider);
  params = prepareParams(params, providerId, transport, contextWindow);
  const base = {
    prompt: promptFor(params, transport),
    ...(params.modelModePolicy ? { modelMode: resolveModelMode(params.modelModePolicy, providerId) } : {}),
    sessionId: params.sessionId,
    // The per-request reply cap has to reach the wire on the streamed
    // path too — the unary seam always forwarded it, and a step that
    // raises the cap after a truncation is only a cap if it does.
    ...(typeof params.maxTokens === "number"
      ? { maxTokens: params.maxTokens }
      : {}),
    ...turnRequestFields(params),
    ...(serverKind === "llama_server" && requestedModel !== undefined ? { localSamplingModelId: requestedModel } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  };
  const request: CompletionRequest =
    transport === "native_tools"
      ? { ...base, ...nativeRequestFields(params) }
      : { ...base, ...grammarRequestFields(params) };
  const scope = deps.requestBudget?.(providerId, request, provider);
  if (scope !== undefined) { request.requestBudget = scope; request.signal = scope.signal ?? request.signal; }
  async function* observedStream(): AsyncGenerator<StreamChunk, CompletionResult, void> {
    const result = yield* provider.completeStream(request);
    notifyTransportCompleted(params);
    return result;
  }
  async function* budgetedStream(): AsyncGenerator<StreamChunk, CompletionResult, void> {
    let result: CompletionResult | undefined;
    // Reply text that arrived, for a stream that ends without a result
    // (a cancel): the day's ledger prices it instead of the whole hold.
    let outputBytes = 0;
    const counted = async function* (): AsyncGenerator<StreamChunk, CompletionResult, void> {
      const inner = observedStream();
      let finished = false;
      try {
        for (;;) {
          const step = await inner.next();
          if (step.done) { finished = true; return step.value; }
          outputBytes += Buffer.byteLength(step.value.delta, "utf8") + Buffer.byteLength(step.value.reasoningDelta, "utf8");
          yield step.value;
        }
      } catch (error) {
        finished = true;
        throw error;
      } finally {
        // A consumer that stops early closes the provider's stream too,
        // as `yield*` would.
        if (!finished) await inner.return(undefined as never);
      }
    };
    try {
      result = yield* counted();
      return result;
    } finally {
      scope?.finish(result, result === undefined ? { outputBytes } : undefined);
    }
  }
  const stream = scope === undefined ? observedStream() : budgetedStream();
  return { primed: await primeStream(stream), transport, serverKind, ...(visionModelMode ? { visionModelMode } : {}) };
}

/**
 * The per-turn model: a pinned request's own, for its link only (it never
 * reaches another); for a chain-picked attempt, the session director's
 * model when the link is the director's (`turnModel`).
 */
function linkModel(deps: LinkAttemptDeps, params: LlmStreamParams, providerId: string): string | undefined {
  if (params.providerId !== undefined) {
    return params.model !== undefined && params.providerId === providerId ? params.model : undefined;
  }
  return deps.turnModel?.(params.sessionId, providerId);
}

/** Actual serving model for pixels only; text keeps main's default-model policy. */
function resolveVisionModelMode(deps: LinkAttemptDeps, params: LlmStreamParams, providerId: string, provider: LlmProvider): ResolvedModelMode | undefined {
  return params.modelModePolicy ? resolveModelMode(params.modelModePolicy, providerId,
    provider.chatModelId ?? linkModel(deps, params, providerId)) : undefined;
}

function prepareParams(params: LlmStreamParams, providerId: string, transport: ToolCallTransport, contextWindow?: number | null): LlmStreamParams {
  if (!params.modelModePolicy || !params.prepareForLink) return params;
  const modelMode = resolveModelMode(params.modelModePolicy, providerId);
  if (modelMode.mode !== "cloud" && !params.contextBudget && !smallerLocalWindow(params, contextWindow)) return params;
  const rebuilt = params.prepareForLink({ modelMode, transport,
    contextWindow: contextWindow === undefined ? params.contextBudget?.window ?? null : contextWindow,
    ...(params.maxTokens !== undefined ? { maxTokens: params.maxTokens } : {}),
  });
  // The rebuilt flat prompt already has the attempted transport's framing.
  return { ...params, ...rebuilt, grammarPrompt: () => rebuilt.prompt };
}

/**
 * A local link whose known window is smaller than the one the step's
 * prompt was built for (ATO-1678): the prompt is rebuilt for that window,
 * and `prepareForLink`'s window check refuses a link the tools alone
 * fill, instead of sending a request that overflows. A same or larger
 * window keeps the prompt as it is, so nothing is rebuilt needlessly.
 */
function smallerLocalWindow(params: LlmStreamParams, contextWindow: number | null | undefined): boolean {
  return (
    typeof contextWindow === "number" && contextWindow > 0 &&
    typeof params.promptWindow === "number" && params.promptWindow > 0 &&
    contextWindow < params.promptWindow
  );
}

/** Timing observation cannot skip or duplicate synchronous accounting. */
function notifyTransportCompleted(params: LlmStreamParams): void {
  try { params.onTransportCompleted?.(); } catch { /* Optional timing telemetry only. */ }
}
