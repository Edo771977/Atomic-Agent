import type { AtomicAgentConfig } from "../config/index.js";
import type { CompletionRequest } from "../llm/provider/completion-types.js";
import type { LlmProvider } from "../llm/provider/llm-provider.js";
import type { ResolvedModel } from "../llm/provider/model-resolver.js";
import { DEFAULT_ANTHROPIC_BASE } from "../llm/provider/anthropic/anthropic-route.js";
import { isOllamaCloudRelay } from "../llm/provider/ollama/model-destination.js";
import { isLocalServerUrl, hasUnresolvedWildcardDnsAddress } from "../llm/provider/openai/local-server-url.js";
import { normalizeOpenAiBaseUrl } from "../llm/provider/openai/normalize-openai-base-url.js";
import type { LlmProviderConfigEntry, ResolvedLlmConfig } from "../llm/provider/registry/provider-types.js";
import { isLoopbackHost, isOfflineNetwork } from "../llm/offline-network.js";
import { assertProviderAllowed, hasProjectConstraints, providerEndpointOf } from "../llm/provider-policy.js";
import { isPrivacyShieldEnabledForRequest, withFreshPrivacyVault } from "../privacy/index.js";
import { verifiablePricing, verifiedAdmissionPricing } from "./link-spend-billing.js";
import { COUNCIL_MAX_PROMPT_CHARS, councilMaximumInputTokens, type CouncilCall, type CouncilPrice } from "../llm/toolcall-bench/index.js";
import { createRequestBudgetScope } from "./request-budget.js";
import { resolveModelPricingFor } from "./resolve-model-pricing.js";
import { runtimeKnownSecrets } from "./runtime-known-secrets.js";
import type { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import { TurnBudgetExhaustedError } from "../llm/reliability/turn-budget-error.js";
import type { DailySpendBudget } from "./daily-spend-budget.js";

const MAX_CALL_MS = 30_000;
export const COUNCIL_BUDGET_OWNER = "models-council";

export class CouncilAdmissionError extends Error {}

interface CouncilLeg {
  entry: LlmProviderConfigEntry;
  model: ResolvedModel;
  url: string;
}

export function councilLeg(config: AtomicAgentConfig, llm: ResolvedLlmConfig, spec: { providerId: string; model?: string }): CouncilLeg {
  const entry = llm.providers.find(item => item.id === spec.providerId);
  if (!entry || !spec.model || (entry.kind !== "openai-compatible" && entry.kind !== "anthropic")) {
    throw new CouncilAdmissionError("Council needs an explicit OpenAI-compatible or Anthropic HTTP model.");
  }
  const baseUrl = entry.baseUrl ?? (entry.kind === "anthropic" ? DEFAULT_ANTHROPIC_BASE : undefined);
  const target = baseUrl === undefined ? null : URL.parse(baseUrl);
  const userModel = entry.userModels?.find(model => model.id === spec.model);
  if (!baseUrl || !target || target.username || target.password || target.search || target.hash
    || (target.protocol !== "https:" && !(target.protocol === "http:" && isLoopbackHost(target.hostname)))
    || isOllamaCloudRelay(entry.id, baseUrl, spec.model)
    || entry.apiKeyCommand?.length || Object.keys(entry.extraBody ?? {}).length
    || Object.keys(userModel?.params ?? {}).length) {
    throw new CouncilAdmissionError("Council cannot attest this model's transport or request settings.");
  }
  const model = resolveModelPricingFor(llm, spec.model, entry.id);
  const contextWindow = userModel?.contextWindow;
  if (model?.kind !== "chat" || contextWindow === undefined || !Number.isSafeInteger(contextWindow)
    || contextWindow <= 0 || !verifiablePricing(verifiedAdmissionPricing(model))) {
    throw new CouncilAdmissionError("Council needs an explicit context window and verified pricing for every model.");
  }
  const url = normalizeOpenAiBaseUrl(baseUrl);
  assertCouncilEndpoint(config, entry, url);
  return { entry, model, url };
}

function assertCouncilEndpoint(config: AtomicAgentConfig, entry: LlmProviderConfigEntry, url: string): void {
  if ((config.network?.offline === true || isOfflineNetwork()) && !isLoopbackHost(new URL(url).hostname)) {
    throw new CouncilAdmissionError("Council cannot send to remote providers in offline mode.");
  }
  assertProviderAllowed(entry.id, {
    constraintsActive: () => hasProjectConstraints(config),
    endpoint: () => {
      const endpoint = providerEndpointOf({ ...entry, baseUrl: url }, config.localModels?.url);
      const local = endpoint.local || isLocalServerUrl(url) || hasUnresolvedWildcardDnsAddress(url);
      return { local, url };
    },
    role: "Council model",
  });
}

/** Check the loaded handle rather than assuming it serves the requested model or endpoint. */
export function attestCouncilHandle(leg: CouncilLeg, provider: LlmProvider | undefined): asserts provider is LlmProvider {
  if (!provider || provider.id !== leg.entry.id || provider.chatModelId !== leg.model.id
    || provider.supportsRequestBudget !== true || provider.textRequestBaseUrl !== leg.url) {
    throw new CouncilAdmissionError("Council could not verify the selected model's loaded transport.");
  }
}

/** Static planning uses known rates only. Physical admission still prices each body. */
export function councilLegPrice(leg: CouncilLeg): CouncilPrice {
  const pricing = verifiedAdmissionPricing(leg.model);
  if (!pricing) return { kind: "unknown" };
  const largestRate = (base: number, ...others: Array<number | undefined>) =>
    Math.max(base, ...others.map(rate => rate ?? base));
  const multiplier = Math.max(1, ...Object.values(pricing.serviceTierMultipliers ?? {}));
  return {
    kind: "priced",
    contextWindow: leg.model.contextWindow,
    ...(leg.entry.maxOutputTokens === undefined ? {} : { maxOutputTokens: leg.entry.maxOutputTokens }),
    pricing: {
      input: largestRate(pricing.input, pricing.cacheRead, pricing.cacheWrite,
        pricing.longContext?.input, pricing.longContext?.cacheRead, pricing.longContext?.cacheWrite) * multiplier,
      output: largestRate(pricing.output, pricing.longContext?.output) * multiplier,
    },
  };
}

/** Every physical completion uses the same shared cap and a separate privacy vault. */
export async function completeCouncil(
  config: AtomicAgentConfig,
  budget: FusionTurnBudget,
  leg: CouncilLeg,
  provider: LlmProvider,
  call: CouncilCall,
  signal: AbortSignal,
  options: { dailyBudget?: DailySpendBudget; verifyOwner?: () => void } = {},
): Promise<string> {
  const callSignal = AbortSignal.any([signal, AbortSignal.timeout(MAX_CALL_MS)]);
  const beforeSend = () => {
    callSignal.throwIfAborted();
    options.verifyOwner?.();
    attestCouncilHandle(leg, provider);
    assertCouncilEndpoint(config, leg.entry, leg.url);
  };
  if (call.prompt.length > COUNCIL_MAX_PROMPT_CHARS) throw new Error("Council prompt exceeds the per-call limit.");
  const maxTokens = Math.min(call.maxTokens, leg.model.contextWindow);
  const request: CompletionRequest = {
    prompt: call.prompt, maxTokens, budgetOwnerSessionId: COUNCIL_BUDGET_OWNER, signal: callSignal, beforeSend,
    ...(call.temperature === undefined ? {} : { temperature: call.temperature }),
  };
  let attempted = false;
  const scope = createRequestBudgetScope(budget, request, provider, leg.entry, leg.model, options.dailyBudget, {
    minimumInputTokens: leg.model.contextWindow,
    maximumInputTokens: councilMaximumInputTokens(call.stage, call.prompt.length, leg.model.contextWindow),
  });
  if (scope?.mode !== "hard") {
    scope?.finish();
    throw new Error("Council could not enforce the shared spend cap for this transport.");
  }
  let result: Awaited<ReturnType<LlmProvider["complete"]>> | undefined;
  try {
    beforeSend();
    result = await withFreshPrivacyVault(() => provider.complete({
      ...request,
      signal: scope.signal ?? callSignal,
      requestBudget: {
        ...scope,
        beforeSend(body) {
          if (attempted) throw new Error("Council does not retry physical requests.");
          beforeSend();
          if (body.model !== leg.model.id || body.tools !== undefined || body.plugins !== undefined
            || body.web_search_options !== undefined || (body.n !== undefined && body.n !== 1)
            || (body.best_of !== undefined && body.best_of !== 1)) {
            throw new Error("Council received an unexpected request shape.");
          }
          scope.beforeSend(body);
          attempted = true;
        },
      },
    }), {
      enabled: config.privacy?.shield.enabled === true || isPrivacyShieldEnabledForRequest(),
      knownSecrets: () => runtimeKnownSecrets(config),
    });
    beforeSend();
    if (!attempted || (result.modelId !== null && result.modelId !== leg.model.id)) {
      throw new Error("Council could not verify the completed model call.");
    }
    return result.content;
  } catch (error) {
    if (error instanceof TurnBudgetExhaustedError) throw new Error("Council shared spend cap reached.");
    if (callSignal.aborted) throw new Error("Council model call cancelled or timed out.");
    throw new Error("Council model call refused or failed.");
  } finally {
    scope.finish(result);
  }
}
