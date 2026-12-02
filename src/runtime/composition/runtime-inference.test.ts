import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as configuration from "../../config/index.js";
import type { AtomicAgentConfig } from "../../config/index.js";
import type { LlmStreamParams } from "../../agent/step/step-contract.js";
import { resolveLlmConfig } from "../../llm/provider/index.js";
import { LlamaServerClient } from "../../llm/llama-server-client.js";
import type { CompletionResult } from "../../llm/llama-server-client.js";
import { PLAIN_INSTRUCT_PROFILE } from "../../llm/model-profile.js";
import { ModelProfileManager } from "../../llm/model-profile-manager.js";
import { DeferredLocalBackendProbes } from "../../llm/local-backend-gate.js";
import { DEFAULT_FALLBACK_TIMING, ProviderFallbackChain } from "../../llm/fallback/index.js";
import { CostAccumulator } from "../../llm/provider/cost-accumulator.js";
import { TurnUsageMeter } from "../../analytics/index.js";
import { StructuredLogger } from "../../tracing/structured-logger.js";
import { OpenAiHttpError } from "../../llm/provider/openai/openai-http.js";
import { DailySpendStore } from "../../session/daily-spend.js";
import { UsageHistoryStore } from "../../session/usage-history.js";
import { usageProjectRef } from "../../session/usage-project-key.js";
import { EMPTY_SESSION_USAGE, SessionUsageLedger } from "../../session/usage-meter.js";
import { DailySpendLimitError } from "../../llm/reliability/spend-limit-error.js";
import { connectRuntimeFallback, connectRuntimeProviders, createRuntimeModelContext, createRuntimeProviderReloads, type RuntimeProviders } from "./runtime-inference.js";
import { FusionTurnBudget } from "../../tools/fusion/turn-budget.js";

function completion(modelId = "priced-model"): CompletionResult {
  return {
    content: "answer", reasoningContent: "", stop: true, truncated: false,
    timing: { promptMs: 1, predictedMs: 2, promptTokens: 10, predictedTokens: 5 },
    cacheHitTokens: 0, slotId: -1, modelId,
    usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
  };
}

const params = { prompt: "request", grammar: "grammar", slotId: -1, sessionId: "turn", usageHistoryOwnerSessionId: "turn" };

describe("runtime provider/context/fallback/reload phases", () => {
  let config: AtomicAgentConfig;
  let logger: StructuredLogger;
  const connected = { getLiveProfile: () => PLAIN_INSTRUCT_PROFILE, getLiveModelId: () => "local-id" };
  let local: { llama: LlamaServerClient; modelAlias: string | null };
  let providers: RuntimeProviders;
  let acquiredRegistry: RuntimeProviders["providerRegistry"] | undefined;
  beforeEach(async () => {
    acquiredRegistry = undefined;
    config = configuration.loadConfig();
    config.localModels.managed.modelId = null;
    config.vision.enabled = true;
    config.llm = {
      ...resolveLlmConfig(config),
      activeTextProvider: "cloud",
      providers: [
        { id: "cloud", kind: "openai-compatible", baseUrl: "http://cloud.invalid", defaultChatModel: "cloud-model", supportsVision: false },
        { id: "served", kind: "openai-compatible", baseUrl: "http://served.invalid", defaultChatModel: "priced-model", supportsVision: true,
          userModels: [{ id: "priced-model", kind: "chat", contextWindow: 32000, supportsTools: "strict", pricing: { input: 1, output: 2 } }] },
        { id: "local", kind: "llama-server", url: "http://local.invalid" },
      ],
    };
    logger = new StructuredLogger({ level: "debug", sinks: [] });
    local = { llama: new LlamaServerClient(), modelAlias: " alias-model " };
    vi.spyOn(configuration, "getConfig").mockImplementation(() => config);
    providers = await connectRuntimeProviders(config, logger, local, connected);
    acquiredRegistry = providers.providerRegistry;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const id of acquiredRegistry?.listIds() ?? []) await acquiredRegistry?.getProvider(id)?.close();
  });

  it("slice resolves the live registry provider with live config transport and per-model strictness", async () => {
    expect(providers.resolveActiveLlmSlice().provider.id).toBe("cloud");
    await providers.providerRegistry.swapActive("served");
    expect(providers.resolveActiveLlmSlice().provider.id).toBe("served");
    expect(providers.resolveActiveLlmSlice().strictTools).toBe(true);
    config = { ...config, llm: { ...resolveLlmConfig(config), toolTransport: "grammar" } };
    expect(providers.resolveActiveLlmSlice().transport).toBe("grammar");
    expect(providers.resolveActiveLlmSlice("local").isLlamaServer).toBe(true);
    expect(providers.resolveActiveLlmSlice("missing").provider.id).toBe("served");
  });

  it("model naming rereads provider config and preserves managed/alias/profile fallback order", () => {
    expect(providers.resolveActiveModelName()).toBe("cloud-model");
    config = { ...config, llm: { ...resolveLlmConfig(config), activeTextProvider: "local", providers: [{ id: "local", kind: "llama-server" }] } };
    config.localModels.managed.modelId = "managed-id";
    expect(providers.resolveActiveModelName()).toBe("managed-id");
    config.localModels.managed.modelId = null;
    expect(providers.resolveActiveModelName()).toBe("alias-model");
  });

  it("route vision uses the current enable flag, pinned route and unknown-provider null", () => {
    expect(providers.resolveRouteVision("cloud")).toBe(false);
    expect(providers.resolveRouteVision("served")).toBe(true);
    expect(providers.resolveRouteVision("missing")).toBeNull();
    config = { ...config, vision: { ...config.vision, enabled: false } };
    expect(providers.resolveRouteVision("served")).toBe(false);
    expect(providers.resolveRouteVision("missing")).toBe(false);
  });

  it("model context partitions learned windows by live provider/model and clamps real catalog values", () => {
    const context = createRuntimeModelContext(config, providers);
    expect(context.resolveCatalogContextWindow()).toBeNull();
    context.observeContextWindow(8192);
    expect(context.resolveCatalogContextWindow()).toBe(8192);
    config = { ...config, llm: { ...resolveLlmConfig(config), activeTextProvider: "served" } };
    expect(context.resolveCatalogContextWindow()).toBe(32000);
    context.observeContextWindow(64000);
    expect(context.resolveCatalogContextWindow()).toBe(32000);
    config = { ...config, llm: { ...resolveLlmConfig(config), activeTextProvider: "cloud" } };
    expect(context.resolveCatalogContextWindow()).toBe(8192);
    context.raiseContextWindowTo(10000);
    expect(context.resolveCatalogContextWindow()).toBe(10000);
  });

  it("files a window a pinned link revealed under that link, never the active model (ATO-1028)", () => {
    // Fusion: the cloud orchestrator is active, a local worker overflowed.
    const context = createRuntimeModelContext(config, providers);
    context.observeContextWindow(8192, "local");
    expect(context.resolveCatalogContextWindow()).toBeNull();
    expect(context.resolveCatalogContextWindow("cloud")).toBeNull();
    expect(context.resolveCatalogContextWindow("local")).toBe(8192);
  });

  it("never sizes prompts from a models.dev snapshot window; a configured one still counts (ATO-647 review)", () => {
    // claude-haiku-4-5 is in the bundled snapshot with a 200k window.
    const anthropic = { id: "anthropic", kind: "openai-compatible", baseUrl: "https://api.anthropic.com", defaultChatModel: "claude-haiku-4-5" } as const;
    config = { ...config, llm: { ...resolveLlmConfig(config), activeTextProvider: "anthropic", providers: [
      ...resolveLlmConfig(config).providers, anthropic,
    ] } };
    const context = createRuntimeModelContext(config, providers);
    expect(context.resolveModelPricing("claude-haiku-4-5", "anthropic")?.source).toBe("snapshot");
    expect(context.resolveCatalogContextWindow()).toBeNull();
    expect(context.resolveCatalogContextWindow("anthropic")).toBeNull();
    config = { ...config, llm: { ...resolveLlmConfig(config), providers: [
      ...resolveLlmConfig(config).providers.filter((p) => p.id !== "anthropic"),
      { ...anthropic, userModels: [{ id: "claude-haiku-4-5", kind: "chat", contextWindow: 150_000 }] },
    ] } };
    expect(context.resolveCatalogContextWindow("anthropic")).toBe(150_000);
  });

  it("an Ollama route learns its real window once per model and the budget uses it (ATO-1276)", async () => {
    config = { ...config, llm: { ...resolveLlmConfig(config), activeTextProvider: "ollama", providers: [
      ...resolveLlmConfig(config).providers,
      { id: "ollama", kind: "openai-compatible", baseUrl: "http://localhost:11434", defaultChatModel: "qwen3:8b" },
    ] } };
    const readOllamaWindow = vi.fn(async () => 4096);
    const context = createRuntimeModelContext(config, providers, { readOllamaWindow });
    await context.primeLocalContextWindow();
    expect(readOllamaWindow).toHaveBeenCalledWith("http://localhost:11434", "qwen3:8b");
    expect(context.resolveCatalogContextWindow()).toBe(4096);
    expect(context.resolveCatalogContextWindow("ollama")).toBe(4096);
    await context.primeLocalContextWindow("ollama");
    expect(readOllamaWindow).toHaveBeenCalledTimes(1);
    // A smaller window the server later refused at still wins.
    context.observeContextWindow(3000, "ollama");
    expect(context.resolveCatalogContextWindow()).toBe(3000);
  });

  it("an Ollama probe that fails leaves the window unknown and never touches other providers", async () => {
    config = { ...config, llm: { ...resolveLlmConfig(config), activeTextProvider: "ollama", providers: [
      ...resolveLlmConfig(config).providers,
      { id: "ollama", kind: "openai-compatible", baseUrl: "http://localhost:11434/v1", defaultChatModel: "llama3.1" },
    ] } };
    const readOllamaWindow = vi.fn(async (): Promise<number | null> => { throw new Error("down"); });
    const context = createRuntimeModelContext(config, providers, { readOllamaWindow });
    await expect(context.primeLocalContextWindow()).resolves.toBeUndefined();
    expect(context.resolveCatalogContextWindow()).toBeNull();
    readOllamaWindow.mockClear();
    await context.primeLocalContextWindow("cloud");
    await context.primeLocalContextWindow("local");
    expect(context.resolveCatalogContextWindow("cloud")).toBeNull();
    expect(readOllamaWindow).not.toHaveBeenCalled();
  });

  it("an Ollama model that is not loaded yet is probed again later, not stuck at a guess (ATO-1276)", async () => {
    config = { ...config, llm: { ...resolveLlmConfig(config), activeTextProvider: "ollama", providers: [
      ...resolveLlmConfig(config).providers,
      { id: "ollama", kind: "openai-compatible", baseUrl: "http://localhost:11434", defaultChatModel: "llama3.1" },
    ] } };
    // First probe: model not loaded, no num_ctx -> the reader knows nothing.
    // After the first request the server loaded it with 32768.
    const readOllamaWindow = vi.fn(async (): Promise<number | null> => null);
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      const context = createRuntimeModelContext(config, providers, { readOllamaWindow });
      await context.primeLocalContextWindow();
      expect(context.resolveCatalogContextWindow()).toBeNull();
      // Inside the retry window: no new probe.
      await context.primeLocalContextWindow();
      expect(readOllamaWindow).toHaveBeenCalledTimes(1);
      readOllamaWindow.mockResolvedValue(32768);
      now.mockReturnValue(1_000_000 + 16_000);
      await context.primeLocalContextWindow();
      expect(readOllamaWindow).toHaveBeenCalledTimes(2);
      expect(context.resolveCatalogContextWindow()).toBe(32768);
    } finally {
      now.mockRestore();
    }
  });

  it("vision wiring follows live providers while retaining the original boot enable snapshot", async () => {
    const context = createRuntimeModelContext(config, providers);
    expect(context.visionOnLiveRoute()).toBe(false);
    await providers.providerRegistry.swapActive("served");
    expect(context.resolveCurrentVisionProvider(undefined)?.id).toBe("served");
    expect(context.resolveCurrentVisionProvider("cloud")?.id).toBe("cloud");
    expect(context.visionOnLiveRoute()).toBe(true);
    config = { ...config, vision: { ...config.vision, enabled: false } };
    expect(providers.resolveRouteVision("served")).toBe(false);
    expect(context.visionOnLiveRoute()).toBe(true);
  });

  function fallback() {
    const fallbackChain = new ProviderFallbackChain({ resolve: () => ({ chain: ["cloud", "served"], timing: DEFAULT_FALLBACK_TIMING }) });
    const localBackend = new DeferredLocalBackendProbes({ isActive: () => false, restore: async () => {} }, false);
    const context = createRuntimeModelContext(config, providers);
    const costAccumulator = new CostAccumulator();
    const turnUsageMeter = new TurnUsageMeter();
    turnUsageMeter.begin("turn");
    const deps = { fallbackChain, resolveActiveLlmSlice: providers.resolveActiveLlmSlice, localBackend, profileManager: undefined, costAccumulator, turnUsageMeter, resolveModelPricing: context.resolveModelPricing };
    return { deps, costAccumulator, turnUsageMeter, fallbackChain };
  }

  it("refuses unverified unary and stream inference overrides under a USD cap", async () => {
    const fixture = fallback();
    const turnBudget = new FusionTurnBudget();
    turnBudget.begin("turn", 0, { usd: 1 });
    const complete = vi.fn(async () => completion());
    const stream = vi.fn(async function* () { return completion(); });
    const wired = connectRuntimeFallback({ overrides: { llamaComplete: complete, llamaCompleteStream: stream } }, { ...fixture.deps, turnBudget });
    await expect(wired.llmComplete(params)).rejects.toThrow(/inference override/);
    await expect(wired.llmCompleteStream!(params).next()).rejects.toThrow(/inference override/);
    expect(complete).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
  });

  it("keeps uncapped inference overrides usable with the shared budget service installed", async () => {
    const fixture = fallback();
    const turnBudget = new FusionTurnBudget();
    turnBudget.begin("turn");
    const complete = vi.fn(async () => completion());
    const wired = connectRuntimeFallback({ overrides: { llamaComplete: complete } }, { ...fixture.deps, turnBudget });
    await wired.llmComplete(params);
    expect(complete).toHaveBeenCalledWith(params);
  });

  it("unary usage is priced against the served pin rather than the active provider", async () => {
    const fixture = fallback();
    const served = providers.providerRegistry.getProvider("served");
    if (!served) throw new Error("served fixture missing");
    vi.spyOn(served, "complete").mockResolvedValue(completion());
    const pick = vi.spyOn(fixture.fallbackChain, "pickProvider");
    const wired = connectRuntimeFallback({}, fixture.deps);
    const result = await wired.llmComplete({ ...params, providerId: "served" });
    expect(result.servedTransport).toBe("native_tools");
    expect(pick).not.toHaveBeenCalled();
    expect(fixture.turnUsageMeter.snapshot("turn")).toMatchObject({ promptTokens: 10, completionTokens: 5, costUsd: 0.00002 });
    expect(fixture.costAccumulator.snapshot().sessionUsd).toBeCloseTo(0.00002);
  });

  it.each([false, true])("tags the loaded handle rather than the selected id (stream=%s)", async streaming => {
    const fixture = fallback();
    const actual = await providers.providerRegistry.swapActive("local");
    const answer = { ...completion(), servedServerKind: "ollama" as const };
    vi.spyOn(actual, "complete").mockImplementation(async request => {
      expect(request).not.toHaveProperty("servedServerKind");
      return answer;
    });
    vi.spyOn(actual, "completeStream").mockImplementation(async function* (request) {
      expect(request).not.toHaveProperty("servedServerKind");
      yield { delta: "answer", reasoningDelta: "", done: false };
      return answer;
    });
    const wired = connectRuntimeFallback({}, { ...fixture.deps, providerRegistry: providers.providerRegistry });
    // The pinned id disappeared; the existing resolver chose the loaded active handle.
    const request = { ...params, providerId: "missing" };
    if (streaming) {
      const stream = wired.llmCompleteStream!(request);
      let next = await stream.next();
      while (!next.done) next = await stream.next();
      expect(next.value.servedServerKind).toBe("llama_server");
    } else {
      expect((await wired.llmComplete(request)).servedServerKind).toBe("llama_server");
    }
  });

  it.each([
    { streaming: false, model: undefined },
    { streaming: true, model: undefined },
    { streaming: false, model: "fixture-variant" },
    { streaming: true, model: "fixture-variant" },
  ])("tags the real Ollama text endpoint (stream=$streaming, model=$model)", async ({ streaming, model }) => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(new URL(url).origin).toBe("http://localhost:11434");
      const request = JSON.parse(String(init?.body));
      expect(request.model).toBe(model ?? "fixture-default");
      expect(request).not.toHaveProperty("servedServerKind");
      if (streaming) {
        return new Response(
          'data: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":null}]}\n\n' +
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          { headers: { "content-type": "text/event-stream" } },
        );
      }
      return Response.json({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] });
    });
    vi.stubGlobal("fetch", fetchImpl);
    try {
      const llm = resolveLlmConfig(config);
      config = { ...config, llm: { ...llm, providers: [
        ...llm.providers,
        { id: "ollama", kind: "openai-compatible", baseUrl: "http://localhost:11434/v1", defaultChatModel: "fixture-default" },
      ] } };
      const { providerRegistry } = providers;
      await providerRegistry.mergeProvidersFromConfig(config, { config, logger });
      const actual = model === undefined ? providerRegistry.getProvider("ollama") : await providerRegistry.modelVariant("ollama", model);
      if (!actual) throw new Error("Ollama fixture missing");
      vi.spyOn(actual, "imageRequestBaseUrl", "get").mockReturnValue("https://vision.invalid");
      const wired = connectRuntimeFallback({}, { ...fallback().deps, providerRegistry });
      const request = { ...params, providerId: "ollama", model };
      let result: CompletionResult;
      if (streaming) {
        const stream = wired.llmCompleteStream!(request);
        let next = await stream.next();
        while (!next.done) next = await stream.next();
        result = next.value;
      } else {
        result = await wired.llmComplete(request);
      }
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(result.servedServerKind).toBe("ollama");
      expect(actual.textRequestBaseUrl).toBe("http://localhost:11434");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // ATO-277: message_sent reads the served link from the meter.
  it("a fallover records the link that actually served, and counts it as a fallback", async () => {
    const fixture = fallback();
    fixture.turnUsageMeter.begin("turn", "cloud");
    const cloud = providers.providerRegistry.getProvider("cloud");
    const served = providers.providerRegistry.getProvider("served");
    if (!cloud || !served) throw new Error("provider fixtures missing");
    vi.spyOn(cloud, "complete").mockRejectedValue(
      new OpenAiHttpError("unavailable", 503, "http://cloud.invalid", false, null, "cloud"),
    );
    vi.spyOn(served, "complete").mockResolvedValue(completion());
    const wired = connectRuntimeFallback({}, fixture.deps);
    await wired.llmComplete(params);
    expect(fixture.turnUsageMeter.snapshot("turn")).toMatchObject({
      servedProviderId: "served",
      fallbackCalls: 1,
      promptTokens: 10,
    });
  });

  it("stream usage reaches both the turn meter and the cost accumulator, once (ATO-1289)", async () => {
    const fixture = fallback();
    const served = providers.providerRegistry.getProvider("served");
    if (!served) throw new Error("served fixture missing");
    vi.spyOn(served, "completeStream").mockImplementation(async function* () {
      yield { delta: "answer", reasoningDelta: "", done: false };
      return completion();
    });
    const wired = connectRuntimeFallback({}, fixture.deps);
    if (!wired.llmCompleteStream) throw new Error("stream fixture missing");
    const stream = wired.llmCompleteStream({ ...params, providerId: "served" });
    let next = await stream.next();
    expect(next.value.servedTransport).toBe("native_tools");
    while (!next.done) next = await stream.next();
    expect(fixture.turnUsageMeter.snapshot("turn")).toMatchObject({ promptTokens: 10, completionTokens: 5, costUsd: 0.00002 });
    expect(fixture.costAccumulator.snapshot().sessionUsd).toBeCloseTo(0.00002);
    expect(fixture.costAccumulator.snapshot().lastModelId).toBe("priced-model");
  });

  it("a streamed completion with no session still reaches the cost accumulator, like the unary path (ATO-1289)", async () => {
    const fixture = fallback();
    const served = providers.providerRegistry.getProvider("served");
    if (!served) throw new Error("served fixture missing");
    vi.spyOn(served, "completeStream").mockImplementation(async function* () {
      yield { delta: "answer", reasoningDelta: "", done: false };
      return completion();
    });
    const wired = connectRuntimeFallback({}, fixture.deps);
    if (!wired.llmCompleteStream) throw new Error("stream fixture missing");
    const noSession = { prompt: params.prompt, grammar: params.grammar, slotId: params.slotId };
    // The type asks for a session; a caller outside a turn has none at run time.
    const stream = wired.llmCompleteStream({ ...noSession, providerId: "served" } as LlmStreamParams);
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    expect(fixture.costAccumulator.snapshot().sessionUsd).toBeCloseTo(0.00002);
    expect(fixture.turnUsageMeter.snapshot("turn")).not.toHaveProperty("costUsd");
  });

  it("a streamed completion the service billed is counted at the billed cost (ATO-1289)", async () => {
    const fixture = fallback();
    const served = providers.providerRegistry.getProvider("served");
    if (!served) throw new Error("served fixture missing");
    const billed = completion();
    billed.usage = { promptTokens: 10, completionTokens: 5, totalTokens: 15, costUsd: 0.5 };
    vi.spyOn(served, "completeStream").mockImplementation(async function* () {
      yield { delta: "answer", reasoningDelta: "", done: false };
      return billed;
    });
    const wired = connectRuntimeFallback({}, fixture.deps);
    if (!wired.llmCompleteStream) throw new Error("stream fixture missing");
    const stream = wired.llmCompleteStream({ ...params, providerId: "served" });
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    expect(fixture.costAccumulator.snapshot().sessionUsd).toBeCloseTo(0.5);
  });

  describe("daily spend and its ceiling (ATO-649)", () => {
    function withDailySpend(limitUsd?: number, onDailyLimit?: "stop" | "local") {
      config.llm = {
        ...(config.llm ?? resolveLlmConfig(config)),
        costTracking: {
          enabled: false,
          showInStatusBar: false,
          dailyResetHourUtc: 0,
          ...(limitUsd !== undefined ? { dailyLimitUsd: limitUsd } : {}),
          ...(onDailyLimit !== undefined ? { onDailyLimit } : {}),
        },
      };
      const dir = mkdtempSync(join(tmpdir(), "daily-spend-"));
      const dailySpend = new DailySpendStore({ path: join(dir, "daily-spend.json") });
      const fixture = fallback();
      return { ...fixture, dailySpend, deps: { ...fixture.deps, dailySpend } };
    }

    it("adds a priced cloud completion to today's total", async () => {
      const fixture = withDailySpend();
      const served = providers.providerRegistry.getProvider("served");
      if (!served) throw new Error("served fixture missing");
      vi.spyOn(served, "complete").mockResolvedValue(completion());
      const wired = connectRuntimeFallback({}, fixture.deps);
      await wired.llmComplete({ ...params, providerId: "served" });
      expect(fixture.dailySpend.today().usd).toBeCloseTo(0.00002);
      expect(fixture.dailySpend.today().pricedCalls).toBe(1);
    });

    // A private-network URL can be a paid gateway (LiteLLM, a team
    // proxy): only the explicit runner/plan kinds are free, as in the turn
    // budget (`request-budget.ts`).
    function servedOnLan(): void {
      const llm = config.llm!;
      config.llm = {
        ...llm,
        providers: llm.providers.map((p) => (p.id === "served" ? { ...p, baseUrl: "http://192.168.1.20:8080" } : p)),
      };
    }

    it("counts a priced openai-compatible link on a LAN address toward today's total", async () => {
      const fixture = withDailySpend();
      servedOnLan();
      const served = providers.providerRegistry.getProvider("served");
      if (!served) throw new Error("served fixture missing");
      vi.spyOn(served, "complete").mockResolvedValue(completion());
      const wired = connectRuntimeFallback({}, fixture.deps);
      await wired.llmComplete({ ...params, providerId: "served" });
      expect(fixture.dailySpend.today().usd).toBeCloseTo(0.00002);
      expect(fixture.dailySpend.today().pricedCalls).toBe(1);
    });

    it("refuses a priced LAN link once today's spend reached the limit", async () => {
      const fixture = withDailySpend(1);
      servedOnLan();
      fixture.dailySpend.record({ kind: "priced", usd: 1.2, source: "provider" });
      const served = providers.providerRegistry.getProvider("served");
      if (!served) throw new Error("served fixture missing");
      const servedCall = vi.spyOn(served, "complete").mockResolvedValue(completion());
      const wired = connectRuntimeFallback({}, fixture.deps);
      await expect(wired.llmComplete({ ...params, providerId: "served" })).rejects.toBeInstanceOf(DailySpendLimitError);
      expect(servedCall).not.toHaveBeenCalled();
    });

    it("refuses every paid link once today's spend reached the limit, before sending", async () => {
      const fixture = withDailySpend(1);
      fixture.dailySpend.record({ kind: "priced", usd: 1.2, source: "provider" });
      const cloud = providers.providerRegistry.getProvider("cloud");
      const served = providers.providerRegistry.getProvider("served");
      if (!cloud || !served) throw new Error("provider fixtures missing");
      const cloudCall = vi.spyOn(cloud, "complete").mockResolvedValue(completion());
      const servedCall = vi.spyOn(served, "complete").mockResolvedValue(completion());
      const wired = connectRuntimeFallback({}, fixture.deps);
      await expect(wired.llmComplete(params)).rejects.toBeInstanceOf(DailySpendLimitError);
      expect(cloudCall).not.toHaveBeenCalled();
      expect(servedCall).not.toHaveBeenCalled();
    });

    it("stops at the limit by default: no paid call now or on a later turn, and no move to the local link", async () => {
      const fixture = withDailySpend(1);
      fixture.dailySpend.record({ kind: "priced", usd: 1.2, source: "provider" });
      const fallbackChain = new ProviderFallbackChain({
        resolve: () => ({ chain: ["cloud", "local"], timing: DEFAULT_FALLBACK_TIMING }),
      });
      const cloud = providers.providerRegistry.getProvider("cloud");
      const localLink = providers.providerRegistry.getProvider("local");
      if (!cloud || !localLink) throw new Error("provider fixtures missing");
      const cloudCall = vi.spyOn(cloud, "complete").mockResolvedValue(completion());
      const localCall = vi.spyOn(localLink, "complete").mockResolvedValue(completion("local-id"));
      const wired = connectRuntimeFallback({}, { ...fixture.deps, fallbackChain });
      const first = await wired.llmComplete(params).then(
        () => null,
        (err: unknown) => err,
      );
      expect(first).toBeInstanceOf(DailySpendLimitError);
      expect((first as DailySpendLimitError).onLimit).toBe("stop");
      expect((first as Error).message).toContain("Daily cloud limit reached: $1.20 of $1.00");
      expect((first as Error).message).toContain("Cloud calls are paused until tomorrow");
      // The next turn the same day is refused the same way.
      await expect(wired.llmComplete({ ...params, sessionId: "next-turn" })).rejects.toBeInstanceOf(
        DailySpendLimitError,
      );
      expect(cloudCall).not.toHaveBeenCalled();
      expect(localCall).not.toHaveBeenCalled();
      expect(fallbackChain.activeOverrideFor("turn")).toBeNull();
    });

    it("onDailyLimit \"local\" moves an over-budget turn on to the local link, which answers", async () => {
      const fixture = withDailySpend(1, "local");
      fixture.dailySpend.record({ kind: "priced", usd: 1.2, source: "provider" });
      const notices: string[] = [];
      const fallbackChain = new ProviderFallbackChain({
        resolve: () => ({ chain: ["cloud", "local"], timing: DEFAULT_FALLBACK_TIMING }),
        noticeSink: (notice) => notices.push(`${notice.from}->${notice.to}:${notice.cause ?? ""}`),
      });
      const cloud = providers.providerRegistry.getProvider("cloud");
      const localLink = providers.providerRegistry.getProvider("local");
      if (!cloud || !localLink) throw new Error("provider fixtures missing");
      const cloudCall = vi.spyOn(cloud, "complete").mockResolvedValue(completion());
      vi.spyOn(localLink, "complete").mockResolvedValue({ ...completion("local-id"), content: "local answer" });
      const wired = connectRuntimeFallback({}, { ...fixture.deps, fallbackChain });
      await expect(wired.llmComplete(params)).resolves.toMatchObject({ content: "local answer" });
      expect(cloudCall).not.toHaveBeenCalled();
      expect(notices).toEqual(["cloud->local:spend-limit"]);
    });

    it("reserves a daily limit alone in the request budget and counts the call once", async () => {
      const fixture = withDailySpend(5);
      const served = providers.providerRegistry.getProvider("served");
      if (!served) throw new Error("served fixture missing");
      const budgets: unknown[] = [];
      vi.spyOn(served, "complete").mockImplementation(async (request) => {
        budgets.push(request.requestBudget);
        request.requestBudget?.beforeSend({ model: "priced-model", messages: [{ role: "user", content: "hi" }], max_tokens: 64 });
        return completion();
      });
      const wired = connectRuntimeFallback({}, fixture.deps);
      await wired.llmComplete({ ...params, providerId: "served" });
      expect(budgets[0]).toBeDefined();
      expect(fixture.dailySpend.today().pricedCalls).toBe(1);
      expect(fixture.dailySpend.today().usd).toBeCloseTo(0.00002, 9);
    });

    // Ollama / LM Studio on this machine with no price: not spend.
    function cloudOnLocalhost(): void {
      const llm = config.llm!;
      config.llm = {
        ...llm,
        providers: llm.providers.map((p) => (p.id === "cloud" ? { ...p, baseUrl: "http://localhost:11434/v1" } : p)),
      };
    }

    it("leaves an unpriced localhost link out of today's total", async () => {
      const fixture = withDailySpend();
      cloudOnLocalhost();
      const cloud = providers.providerRegistry.getProvider("cloud");
      if (!cloud) throw new Error("cloud fixture missing");
      vi.spyOn(cloud, "complete").mockResolvedValue(completion("cloud-model"));
      const wired = connectRuntimeFallback({}, fixture.deps);
      await wired.llmComplete({ ...params, providerId: "cloud" });
      expect(fixture.dailySpend.today()).toMatchObject({ usd: 0, pricedCalls: 0, unpricedCalls: 0 });
      expect(wired.dailySpendLimit.refuses("cloud")).toBe(false);
    });

    it("onDailyLimit \"local\" lands a refused paid link on an unpriced localhost link", async () => {
      const fixture = withDailySpend(1, "local");
      cloudOnLocalhost();
      fixture.dailySpend.record({ kind: "priced", usd: 1.2, source: "provider" });
      const fallbackChain = new ProviderFallbackChain({
        resolve: () => ({ chain: ["served", "cloud"], timing: DEFAULT_FALLBACK_TIMING }),
      });
      const cloud = providers.providerRegistry.getProvider("cloud");
      const served = providers.providerRegistry.getProvider("served");
      if (!cloud || !served) throw new Error("provider fixtures missing");
      const servedCall = vi.spyOn(served, "complete").mockResolvedValue(completion());
      vi.spyOn(cloud, "complete").mockResolvedValue({ ...completion("cloud-model"), content: "ollama answer" });
      const wired = connectRuntimeFallback({}, { ...fixture.deps, fallbackChain });
      await expect(wired.llmComplete(params)).resolves.toMatchObject({ content: "ollama answer" });
      expect(servedCall).not.toHaveBeenCalled();
    });

    it("tells the model router which links today's ceiling refuses", () => {
      const fixture = withDailySpend(1);
      const wired = connectRuntimeFallback({}, fixture.deps);
      expect(wired.dailySpendLimit.refuses("cloud")).toBe(false);
      fixture.dailySpend.record({ kind: "priced", usd: 1.2, source: "provider" });
      expect(wired.dailySpendLimit.refuses("cloud")).toBe(true);
      expect(wired.dailySpendLimit.refuses("local")).toBe(false);
    });

    it("lets paid links through below the limit and with no limit set", async () => {
      for (const limit of [5, undefined]) {
        const fixture = withDailySpend(limit);
        fixture.dailySpend.record({ kind: "priced", usd: 1.2, source: "provider" });
        const served = providers.providerRegistry.getProvider("served");
        if (!served) throw new Error("served fixture missing");
        vi.spyOn(served, "complete").mockResolvedValue(completion());
        const wired = connectRuntimeFallback({}, fixture.deps);
        await expect(wired.llmComplete({ ...params, providerId: "served" })).resolves.toMatchObject({
          content: "answer",
        });
      }
    });
  });

  describe("per-day token history (ATO-2352)", () => {
    function withHistory() {
      const dir = mkdtempSync(join(tmpdir(), "usage-history-"));
      const usageHistory = new UsageHistoryStore({
        path: join(dir, "usage-history.json"),
        now: () => Date.UTC(2026, 10, 12, 12),
        workingDirOf: (id) => (id === "turn" ? join(dir, "my-project") : null),
      });
      const fixture = fallback();
      return { usageHistory, projectDir: join(dir, "my-project"), deps: { ...fixture.deps, usageHistory,
        captureUsageHistory: (id: string | undefined) => id === undefined ? undefined : Object.assign(() => true, { ownerSessionId: id }) } };
    }

    it.each([false, true])("classifies a gateway from the served model, not its unpriced default (stream=%s)", async streaming => {
      config.llm!.providers = config.llm!.providers.map(entry => entry.id === "served"
        ? { ...entry, baseUrl: "http://127.0.0.1:19001/v1", defaultChatModel: "unpriced-default" } : entry);
      const fixture = withHistory();
      const served = providers.providerRegistry.getProvider("served")!;
      vi.spyOn(served, "complete").mockResolvedValue(completion("priced-model"));
      vi.spyOn(served, "completeStream").mockImplementation(async function* () { return completion("priced-model"); });
      const wired = connectRuntimeFallback({}, fixture.deps);
      if (streaming) { const stream = wired.llmCompleteStream!({ ...params, providerId: "served" }); while (!(await stream.next()).done) { /* drain */ } }
      else await wired.llmComplete({ ...params, providerId: "served" });
      expect(fixture.usageHistory.read().days["2026-11-12"]?.[0]).toMatchObject({ billing: "cloud", model: "priced-model", usd: 0,
        pricedCalls: 0, estimatedCalls: 1, estimatedUsd: 0.00002 });
    });

    it("does not borrow a priced default for an unpriced served model, but retains a reported bill", async () => {
      config.llm!.providers = config.llm!.providers.map(entry => entry.id === "served"
        ? { ...entry, baseUrl: "http://127.0.0.1:19001/v1" } : entry);
      const fixture = withHistory();
      const served = providers.providerRegistry.getProvider("served")!;
      vi.spyOn(served, "complete").mockResolvedValueOnce(completion("unpriced-served"))
        .mockResolvedValueOnce({ ...completion("unpriced-served"), usage: { ...completion().usage!, costUsd: 0.3 } });
      const wired = connectRuntimeFallback({}, fixture.deps);
      await wired.llmComplete({ ...params, providerId: "served" });
      await wired.llmComplete({ ...params, providerId: "served" });
      expect(fixture.usageHistory.read().days["2026-11-12"]).toMatchObject([
        { billing: "local", model: "unpriced-served", usd: 0, estimatedCalls: 0, unpricedCalls: 0 },
        { billing: "cloud", model: "unpriced-served", usd: 0.3, pricedCalls: 1 },
      ]);
    });

    it("does not persist private or unknown owners in unary or streamed completions", async () => {
      const fixture = withHistory();
      const allowed = vi.fn(() => undefined);
      const served = providers.providerRegistry.getProvider("served")!;
      vi.spyOn(served, "complete").mockResolvedValue(completion());
      vi.spyOn(served, "completeStream").mockImplementation(async function* () { return completion(); });
      const wired = connectRuntimeFallback({}, { ...fixture.deps, captureUsageHistory: allowed });
      await wired.llmComplete({ ...params, providerId: "served", budgetOwnerSessionId: "private-parent" });
      const stream = wired.llmCompleteStream!({ ...params, providerId: "served", budgetOwnerSessionId: "private-parent" });
      while (!(await stream.next()).done) { /* drain */ }
      expect(fixture.usageHistory.read().days).toEqual({});
      expect(allowed.mock.calls).toEqual([["private-parent"], ["private-parent"]]);
    });

    it("records the fresh bill once on each resumed/Fusion call without replaying ledger totals", async () => {
      const fixture = withHistory();
      const sessionUsage = new SessionUsageLedger();
      const carried = { ...EMPTY_SESSION_USAGE, costUsd: 9, pricedCalls: 30 };
      sessionUsage.seed("parent", carried);
      sessionUsage.forward("worker", "parent");
      sessionUsage.forward("worker-resumed", "parent");
      const served = providers.providerRegistry.getProvider("served")!;
      vi.spyOn(served, "complete").mockResolvedValue({ ...completion(), usage: { ...completion().usage!, costUsd: 0.3 } });
      const allowed = vi.fn((id: string | undefined) => id === undefined ? undefined : Object.assign(() => true, { ownerSessionId: id }));
      const wired = connectRuntimeFallback({}, { ...fixture.deps, sessionUsage, captureUsageHistory: allowed });
      await wired.llmComplete({ ...params, sessionId: "worker", budgetOwnerSessionId: "parent", providerId: "served" });
      sessionUsage.seed("parent", carried);
      await wired.llmComplete({ ...params, sessionId: "worker-resumed", budgetOwnerSessionId: "parent", providerId: "served" });
      expect(fixture.usageHistory.read().days["2026-11-12"]?.[0]).toMatchObject({ calls: 2, usd: 0.6, pricedCalls: 2 });
      expect(allowed.mock.calls).toEqual([["parent"], ["parent"]]);
      expect(sessionUsage.get("parent")?.costUsd).toBeCloseTo(9.6);
    });

    it("records a streamed priced cloud completion's tokens and cost under today", async () => {
      const fixture = withHistory();
      const served = providers.providerRegistry.getProvider("served");
      if (!served) throw new Error("served fixture missing");
      vi.spyOn(served, "completeStream").mockImplementation(async function* () {
        yield { delta: "answer", reasoningDelta: "", done: false };
        return completion();
      });
      const wired = connectRuntimeFallback({}, fixture.deps);
      if (!wired.llmCompleteStream) throw new Error("stream fixture missing");
      const stream = wired.llmCompleteStream({ ...params, providerId: "served" });
      let next = await stream.next();
      while (!next.done) next = await stream.next();
      const row = fixture.usageHistory.read().days["2026-11-12"]?.[0];
      expect(row).toMatchObject({ billing: "cloud", providerId: "served", model: "priced-model", calls: 1, inputTokens: 10, outputTokens: 5, estimatedCalls: 1, pricedCalls: 0, usd: 0 });
      expect(row?.estimatedUsd).toBeCloseTo(0.00002);
    });

    it("records a local completion from its timings, as local and unbilled", async () => {
      const fixture = withHistory();
      const localLink = providers.providerRegistry.getProvider("local");
      if (!localLink) throw new Error("local fixture missing");
      const local: CompletionResult = { ...completion("local-id"), timing: { promptMs: 1, predictedMs: 2, promptTokens: 300, predictedTokens: 20 }, cacheHitTokens: 100 };
      delete local.usage;
      vi.spyOn(localLink, "complete").mockResolvedValue(local);
      const wired = connectRuntimeFallback({}, fixture.deps);
      await wired.llmComplete({ ...params, providerId: "local" });
      expect(fixture.usageHistory.read().days["2026-11-12"]?.[0]).toMatchObject({
        billing: "local", model: "local-id", inputTokens: 300, outputTokens: 20, cachedTokens: 100, usd: 0, unpricedCalls: 0,
      });
    });

    it("files the call under the session's project and counts the session (ATO-2442)", async () => {
      const fixture = withHistory();
      const localLink = providers.providerRegistry.getProvider("local");
      if (!localLink) throw new Error("local fixture missing");
      const local: CompletionResult = { ...completion("local-id"), timing: { promptMs: 1, predictedMs: 2, promptTokens: 300, predictedTokens: 20 } };
      delete local.usage;
      vi.spyOn(localLink, "complete").mockResolvedValue(local);
      const wired = connectRuntimeFallback({}, fixture.deps);
      await wired.llmComplete({ ...params, providerId: "local" });
      const file = fixture.usageHistory.read();
      expect(file.projects?.["2026-11-12"]?.map((p) => [p.label, p.billing, p.inputTokens])).toEqual([[usageProjectRef(fixture.projectDir).label, "local", 300]]);
      expect(file.sessions?.["2026-11-12"]).toHaveLength(1);
    });
  });

  it("a local completion without a usage block still counts its timings toward the turn, unpriced (ATO-276)", async () => {
    const fixture = fallback();
    const served = providers.providerRegistry.getProvider("served");
    if (!served) throw new Error("served fixture missing");
    const local: CompletionResult = { ...completion(), timing: { promptMs: 1, predictedMs: 2, promptTokens: 300, predictedTokens: 20 }, cacheHitTokens: 100 };
    delete local.usage;
    vi.spyOn(served, "complete").mockResolvedValue(local);
    const wired = connectRuntimeFallback({}, fixture.deps);
    await wired.llmComplete({ ...params, providerId: "served" });
    const snapshot = fixture.turnUsageMeter.snapshot("turn");
    // #735 records which provider served the turn; no costUsd: unpriced.
    // ATO-1026 adds the local server's own prefill / generation time.
    expect(snapshot).toEqual({
      promptTokens: 300, completionTokens: 20, cachedTokens: 100, servedProviderId: "served",
      prefillMs: 1, genMs: 2, genTokensPerS: 10_000,
    });
    expect(fixture.costAccumulator.snapshot().sessionUsd).toBe(0);
  });

  it("prepareLocalLink warms a cold local route once and later refreshes only stale state", async () => {
    const fixture = fallback();
    const events: string[] = [];
    const localBackend = new DeferredLocalBackendProbes({ isActive: () => false, restore: async () => { events.push("restore"); } }, false);
    const profileManager = new ModelProfileManager({ llama: local.llama, initialProfile: PLAIN_INSTRUCT_PROFILE, initialGrammar: "initial", initialModelId: null });
    vi.spyOn(profileManager, "refreshIfStale").mockImplementation(async () => {
      events.push("stale"); return { profileChanged: false, profileId: "plain-instruct", modelId: null };
    });
    const wired = connectRuntimeFallback({}, { ...fixture.deps, localBackend, profileManager });
    await wired.prepareLocalLink("cloud");
    expect(events).toEqual([]);
    await wired.prepareLocalLink("local");
    expect(events).toEqual(["restore"]);
    await wired.prepareLocalLink("local");
    expect(events).toEqual(["restore", "stale"]);
    expect(localBackend.takeLinkServed()).toBe(true);
  });

  it("completion/stream overrides retain exact identity and disableStreaming precedence", () => {
    const fixture = fallback();
    const complete = async () => completion();
    const stream = async function* () { yield { delta: "", reasoningDelta: "", done: true }; return completion(); };
    expect(connectRuntimeFallback({ overrides: { llamaComplete: complete } }, fixture.deps).llmCompleteStream).toBeUndefined();
    const wired = connectRuntimeFallback({ overrides: { llamaComplete: complete, llamaCompleteStream: stream } }, fixture.deps);
    expect(wired.llmComplete).toBe(complete);
    expect(wired.llmCompleteStream).toBe(stream);
    expect(connectRuntimeFallback({ overrides: { disableStreaming: true, llamaCompleteStream: stream } }, fixture.deps).llmCompleteStream).toBeUndefined();
  });

  it("reload creation reads current config at its own phase and each reload resets before reading", async () => {
    const events: string[] = [];
    vi.mocked(configuration.getConfig).mockImplementation(() => { events.push("read"); return config; });
    vi.spyOn(configuration, "resetConfigCache").mockImplementation(() => { events.push("reset"); });
    const merge = vi.spyOn(providers.providerRegistry, "mergeProvidersFromConfig").mockImplementation(async (fresh, ctx) => {
      events.push("merge"); expect(fresh).toBe(config); expect(ctx.config).toBe(config); expect(ctx.llamaClient).toBe(local.llama);
      expect(ctx.getProfile).toBe(connected.getLiveProfile); expect(ctx.getModelId).toBe(connected.getLiveModelId); return ["added"];
    });
    const replace = vi.spyOn(providers.providerRegistry, "replaceProviderFromConfig").mockImplementation(async (id, fresh, ctx) => {
      events.push(`replace:${id}`); expect(fresh).toBe(config); expect(ctx.config).toBe(config);
    });
    const reloads = createRuntimeProviderReloads(logger, local, connected, providers.providerRegistry);
    expect(events).toEqual(["read"]);
    config = { ...config, agent: { ...config.agent, maxSteps: 17 } };
    await reloads.reloadLlmProviders();
    await reloads.reloadLlmProvider("served");
    expect(events).toEqual(["read", "reset", "read", "merge", "reset", "read", "replace:served"]);
    expect(merge).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("reload propagates the original registry rejection after resetting config", async () => {
    const failure = new Error("registry factory rejected");
    vi.spyOn(configuration, "resetConfigCache").mockImplementation(() => {});
    vi.spyOn(providers.providerRegistry, "replaceProviderFromConfig").mockRejectedValue(failure);
    const reloads = createRuntimeProviderReloads(logger, local, connected, providers.providerRegistry);
    await expect(reloads.reloadLlmProvider("served")).rejects.toBe(failure);
  });
});
