import { assertOllamaCloudAdmission, isOllamaCloudRelay } from "../llm/provider/ollama/cloud-relay.js";
import type { AtomicAgentConfig } from "../config/index.js";
import { isLoopbackHost, isOfflineNetwork } from "../llm/offline-network.js";
import { assertProviderAllowed, hasProjectConstraints, type ProviderEndpoint } from "../llm/provider-policy.js";
import type { LlmProvider } from "../llm/provider/llm-provider.js";
import { isLocalServerUrl } from "../llm/provider/openai/local-server-url.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-types.js";
import { isPrivacyShieldEnabledForRequest } from "../privacy/index.js";
import type { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import type { VisionDescribeToolOptions } from "../tools/vision/describe.js";
import type { DailySpendBudget } from "./daily-spend-budget.js";
import { createRequestBudgetScope } from "./request-budget.js";
import { resolveVisionLocalOnly } from "./vision-local-only.js";
import { resolveModelPricingFor } from "./resolve-model-pricing.js";

/** Image bytes cannot be text-masked. Explicit local-only choices and
 * privacy controls surround the same destination/provider policy as text. */
export function createVisionRequestPreparer(deps: {
  readConfig: () => AtomicAgentConfig;
  endpoint: (provider: LlmProvider) => (ProviderEndpoint & { kind?: string; privacyShield?: "on" | "off" | "auto" }) | undefined;
  /** A selected local run mode that is still effective after provider switching. */
  localOnly?: () => boolean;
  turnBudget?: FusionTurnBudget;
  dailyBudget?: () => DailySpendBudget | undefined;
}): NonNullable<VisionDescribeToolOptions["prepareRequest"]> {
  return (provider, ctx, prompt) => {
    const check = (): void => {
      ctx.signal.throwIfAborted();
      const config = deps.readConfig();
      const endpoint = deps.endpoint(provider);
      if (endpoint?.url === undefined) throw new Error("vision is not available: provider endpoint is unknown");
      let loopback: boolean;
      try { loopback = isLoopbackHost(new URL(endpoint.url).hostname); }
      catch { throw new Error("vision is not available: invalid provider endpoint"); }
      assertProviderAllowed(provider.id, { constraintsActive: () => hasProjectConstraints(config), endpoint: () => endpoint });
      const entry = resolveLlmConfig(config).providers.find(p => p.id === provider.id);
      // Absence on the loaded handle means auto, just as on the text path.
      // Live config may have an override that this provider has not reloaded.
      const shieldMode = endpoint.privacyShield ?? "auto";
      // An explicit on also protects a local gateway, as on the text path.
      // Pixels cannot be masked, so refuse before any local fast path.
      if (shieldMode === "on") {
        throw new Error("Privacy Shield refuses images because this provider forces protection and image bytes cannot be masked");
      }
      if (endpoint.kind === "openai-compatible" && isOllamaCloudRelay(provider.id, endpoint.url, provider.chatModelId ?? ctx.model)) {
        if (config.network?.offline) throw new Error("offline mode refuses Ollama Cloud image requests");
        assertOllamaCloudAdmission({ providerId: provider.id, daemonUrl: endpoint.url, media: "image", shield: shieldMode, sessionId: ctx.sessionId,
          localOnly: resolveVisionLocalOnly(ctx, entry, provider.chatModelId) || deps.localOnly?.() === true });
      }
      if (loopback) return;
      if (isOfflineNetwork() || config.network?.offline) throw new Error("offline mode refuses remote image requests");
      // URL locality matches text. A legacy model/run-mode deduction is
      // descriptive; only the person's explicit local choice forbids egress.
      if (isLocalServerUrl(endpoint.url)) return;
      if (shieldMode !== "off" && isPrivacyShieldEnabledForRequest(ctx.sessionId)) {
        throw new Error("Privacy Shield refuses remote images because image bytes cannot be masked");
      }
      if (resolveVisionLocalOnly(ctx, entry, provider.chatModelId) || deps.localOnly?.()) {
        throw new Error("a local-only turn cannot send images to a remote host");
      }
    };
    check();
    const config = deps.readConfig();
    const resolved = resolveLlmConfig(config);
    const entry = resolved.providers.find(p => p.id === provider.id);
    const request = { prompt, sessionId: ctx.sessionId, model: ctx.model ?? provider.chatModelId, maxOutputTokens: 4096, signal: ctx.signal };
    const scope = createRequestBudgetScope(deps.turnBudget, request, provider, entry,
      resolveModelPricingFor(resolved, provider.chatModelId ?? ctx.model ?? null, provider.id), deps.dailyBudget?.());
    return {
      beforeSend: check,
      signal: scope?.signal ?? ctx.signal,
      ...(scope === undefined ? {} : { requestBudget: scope }),
      finish: (result) => scope?.finish(result === undefined ? undefined : { content: result.text, reasoningContent: "", stop: true, truncated: false, cacheHitTokens: 0, slotId: -1, modelId: provider.chatModelId ?? null,
        timing: { promptMs: 0, predictedMs: result.durationMs, promptTokens: result.usage?.promptTokens ?? 0, predictedTokens: result.usage?.completionTokens ?? 0 }, ...(result.usage ? { usage: result.usage } : {}) }),
    };
  };
}
