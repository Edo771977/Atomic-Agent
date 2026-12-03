import { getConfig } from "../config/index.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-types.js";
import type { ProviderRegistry } from "../llm/provider/registry/provider-registry.js";
import { effectiveDailyLimitUsd } from "../session/daily-spend.js";
import { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import type { ResearchModelRun } from "../tools/research/research-deep-tool.js";
import type { ToolContext } from "../tools/tool-registry.js";
import { attestCouncilHandle, completeCouncil, COUNCIL_BUDGET_OWNER, councilLeg } from "./auxiliary-model-admission.js";
import type { DailySpendBudget } from "./daily-spend-budget.js";

export function prepareResearchModel(
  providers: Pick<ProviderRegistry, "getProvider"> & Partial<Pick<ProviderRegistry, "modelVariant">>,
  sessionCheck: (ctx: ToolContext) => void,
  dailyBudget?: DailySpendBudget,
  parentTurn?: FusionTurnBudget,
) {
  return async (spec: string, budgetUsd: number, ctx: ToolContext): Promise<ResearchModelRun> => {
    sessionCheck(ctx);
    const config = getConfig();
    if (effectiveDailyLimitUsd(config.llm?.costTracking?.dailyLimitUsd) !== null && dailyBudget === undefined) {
      throw new Error("Research cannot enforce the daily spend ceiling.");
    }
    const colon = spec.indexOf(":");
    const providerId = spec.slice(0, colon);
    const model = spec.slice(colon + 1);
    const leg = councilLeg(config, resolveLlmConfig(config), { providerId, model });
    const base = providers.getProvider(providerId);
    const provider = base?.chatModelId === model ? base : await providers.modelVariant?.(providerId, model);
    attestCouncilHandle(leg, provider);
    const budget = new FusionTurnBudget();
    budget.begin(COUNCIL_BUDGET_OWNER, 0, { usd: budgetUsd, timeMs: 120_000 });
    const verifyOwner = () => {
      sessionCheck(ctx);
      if (getConfig() !== config) throw new Error("Research settings changed since consent.");
    };
    ctx.signal.throwIfAborted();
    verifyOwner();
    const parentLimits = parentTurn?.requestLimits(ctx.sessionId);
    const timeLeft = parentLimits?.timeMs === undefined ? undefined : parentTurn?.requestTimeLeftMs(ctx.sessionId);
    if (timeLeft !== undefined && timeLeft <= 0) throw new Error("The calling turn's time cap has expired.");
    const parentSignal = timeLeft === undefined ? undefined : AbortSignal.timeout(Math.min(Math.ceil(timeLeft), 120_000));
    // Reserve the entire approved Research ceiling before the first crawl. This
    // encloses its own per-send holds and makes the parent's cap visible to peers.
    const parentHold = parentLimits?.usd === undefined ? undefined : parentTurn?.reserveRequest(ctx.sessionId, budgetUsd);
    let closed = false;
    return {
      ...(parentSignal === undefined ? {} : { signal: parentSignal }),
      async complete(prompt, signal) {
        if (closed) throw new Error("The research model run is closed.");
        return completeCouncil(config, budget, leg, provider, {
          // The shared content-bearing input bound covers serialized page text and framing.
          stage: "rank", spec, prompt, maxTokens: 1024,
        }, signal, { verifyOwner, ...(dailyBudget === undefined ? {} : { dailyBudget }) });
      },
      close() {
        if (closed) return;
        closed = true;
        const spent = budget.settledRequestUsd(COUNCIL_BUDGET_OWNER);
        if (spent === 0) parentHold?.release();
        else parentHold?.settle(spent);
        budget.end(COUNCIL_BUDGET_OWNER);
      },
    };
  };
}
