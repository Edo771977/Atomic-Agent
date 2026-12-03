import { getConfig } from "../config/index.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-types.js";
import type { ProviderRegistry } from "../llm/provider/registry/provider-registry.js";
import { effectiveDailyLimitUsd } from "../session/daily-spend.js";
import { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import type { ToolContext } from "../tools/tool-registry.js";
import { attestCouncilHandle, completeCouncil, COUNCIL_BUDGET_OWNER, councilLeg } from "./auxiliary-model-admission.js";
import type { DailySpendBudget } from "./daily-spend-budget.js";

export function prepareResearchModel(
  providers: Pick<ProviderRegistry, "getProvider"> & Partial<Pick<ProviderRegistry, "modelVariant">>,
  sessionCheck: (ctx: ToolContext) => void,
  dailyBudget?: DailySpendBudget,
) {
  return async (spec: string, budgetUsd: number, ctx: ToolContext) => {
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
    return (prompt: string, signal: AbortSignal) =>
      completeCouncil(config, budget, leg, provider, {
        // The shared content-bearing input bound covers serialized page text and framing.
        stage: "rank", spec, prompt, maxTokens: 1024,
      }, signal, { verifyOwner, ...(dailyBudget === undefined ? {} : { dailyBudget }) });
  };
}
