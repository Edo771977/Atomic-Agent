import { getConfig } from "../config/index.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-types.js";
import {
  currentProviderPolicy,
  findProviderNotAllowed,
  intersectProviderPolicies,
  resolveProjectConstraint,
  runWithProviderPolicy,
} from "../llm/provider-policy.js";
import {
  COUNCIL_MAX_PROMPT_CHARS,
  councilMembers,
  councilOverBudget,
  describeCouncilCost,
  forecastCouncilCost,
  formatCouncilReport,
  parseCouncilSeats,
  runCouncil,
  seatSpecs,
  type CouncilCall,
  type CouncilSeat,
} from "../llm/toolcall-bench/index.js";
import { effectiveDailyLimitUsd } from "../session/daily-spend.js";
import { AGENT_TOOL_CHILD_ENV } from "../sandbox/command-env.js";
import { FusionTurnBudget } from "../tools/fusion/turn-budget.js";
import { buildSpecProviders, closeSpecProviders, parseModelSpecs, type ModelSpec } from "./models-bench-providers.js";
import {
  attestCouncilHandle,
  completeCouncil,
  COUNCIL_BUDGET_OWNER,
  CouncilAdmissionError,
  councilLeg,
  councilLegPrice,
} from "../runtime/auxiliary-model-admission.js";
import type { ModelsBenchDeps } from "./models-toolcall-bench.js";

const MAX_QUESTION_CHARS = 8_000;
const COUNCIL_TIME_MS = 120_000;
const OPTIONS_WITH_VALUE = new Set(["--models", "--judge", "--chairman", "--budget-usd", "--max-usd"]);
const FLAGS = new Set(["--json", "--council", "--consent", "--dry-run", "--rank", "--no-rank"]);
const USAGE =
  'usage: atomic-agent models council "<question>" --models <provider:model>,... --judge <provider:model> [--chairman <provider:model>] [--rank] [--json] (--dry-run | --consent --budget-usd <usd> | --consent --max-usd <usd>)\n';

type CouncilOptions = {
  question: string;
  seats: CouncilSeat[];
  recipients: ModelSpec[];
  judge: string;
  chairman: string | null;
  rank: boolean;
  rejectOverForecast: boolean;
  json: boolean;
} & (
  | { dryRun: true; budgetUsd: number | undefined }
  | { dryRun: false; budgetUsd: number }
);

const EXPLICIT_SPEC = /^[^:*,\s]+:[^*,\s]+$/;

function readOptions(args: readonly string[]): CouncilOptions | undefined {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  const words: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (OPTIONS_WITH_VALUE.has(arg)) {
      const value = args[++i]?.trim();
      if (!value || value.startsWith("--") || values.has(arg)) return undefined;
      values.set(arg, value);
    } else if (FLAGS.has(arg)) {
      if (flags.has(arg)) return undefined;
      flags.add(arg);
    } else if (arg.startsWith("--")) {
      return undefined;
    } else {
      words.push(arg);
    }
  }
  const question = words.join(" ").trim();
  const rawModels = values.get("--models");
  const rawJudge = values.get("--judge");
  const selectedChairman = values.get("--chairman");
  const chairman = selectedChairman === undefined || selectedChairman === "none" ? null : selectedChairman;
  const ceiling = values.get("--max-usd");
  const budget = values.get("--budget-usd");
  const rawBudget = ceiling ?? budget;
  const dryRun = flags.has("--dry-run");
  const rank = flags.has("--rank");
  if (!question || question.length > MAX_QUESTION_CHARS || !rawModels || !rawJudge || !EXPLICIT_SPEC.test(rawJudge)
    || (chairman !== null && !EXPLICIT_SPEC.test(chairman)) || (rank && flags.has("--no-rank"))
    || (budget !== undefined && ceiling !== undefined) || (!dryRun && (!flags.has("--consent") || !rawBudget))) return undefined;
  const budgetUsd = rawBudget === undefined ? undefined : Number(rawBudget);
  if (budgetUsd !== undefined && (!/^\d+(?:\.\d+)?$/.test(rawBudget ?? "")
    || !Number.isFinite(budgetUsd) || budgetUsd <= 0)) return undefined;
  // Do not let the upstream parser substitute the active model or accept an
  // accidental empty item. Every recipient is chosen by the operator.
  if (rawModels.split(",").some(entry => entry.trim() === "")) return undefined;
  const seated = parseCouncilSeats(rawModels, "");
  if (!seated.ok || seated.seats.some(seat => !EXPLICIT_SPEC.test(seat.spec))) return undefined;
  const distinct = new Set([...seatSpecs(seated.seats), rawJudge, ...(chairman === null ? [] : [chairman])]);
  const recipients = parseModelSpecs([...distinct].join(","), "");
  const common = { question, seats: seated.seats, recipients, judge: rawJudge, chairman, rank,
    rejectOverForecast: ceiling !== undefined, json: flags.has("--json") };
  if (dryRun) return { ...common, dryRun, budgetUsd };
  return budgetUsd === undefined ? undefined : { ...common, dryRun, budgetUsd };
}

export async function runModelsCouncil(
  args: readonly string[],
  deps: ModelsBenchDeps & { signal?: AbortSignal } = {},
): Promise<number> {
  const write = deps.write ?? ((t: string) => process.stdout.write(t));
  const writeErr = deps.writeErr ?? ((t: string) => process.stderr.write(t));
  const options = readOptions(args);
  if (!options) {
    writeErr(USAGE);
    return 2;
  }
  // The host CLI restores this marker from OS containment before any
  // command dispatch. A flag supplied by a tool is not operator consent.
  if (Object.keys(process.env).some(name => name.toUpperCase() === AGENT_TOOL_CHILD_ENV)) {
    writeErr("Council consent is operator-only. Run it directly from your terminal.\n");
    return 1;
  }
  const { question, seats, recipients, judge, chairman, rank, dryRun, budgetUsd, rejectOverForecast, json } = options;
  const config = deps.config ?? getConfig();
  const inherit = currentProviderPolicy();
  const folder = resolveProjectConstraint(config, process.cwd());
  const policy = inherit && folder ? intersectProviderPolicies(inherit, folder) : (inherit ?? folder);
  return runWithProviderPolicy(policy, async () => {
    const totalTime = AbortSignal.timeout(COUNCIL_TIME_MS);
    const signal = deps.signal === undefined ? totalTime : AbortSignal.any([deps.signal, totalTime]);
    const llm = resolveLlmConfig(config);
    let built: Awaited<ReturnType<typeof buildSpecProviders>> | undefined;
    const budget = new FusionTurnBudget();
    try {
      signal.throwIfAborted();
      if (!dryRun && effectiveDailyLimitUsd(config.llm?.costTracking?.dailyLimitUsd) !== null) {
        throw new CouncilAdmissionError("Council cannot use the shared daily spend ledger from this command.");
      }
      const legs = new Map(recipients.map(spec => [spec.spec, councilLeg(config, llm, spec)]));
      const forecast = forecastCouncilCost({
        question, seats, judge, chairman, rank, priceOf: spec => councilLegPrice(legs.get(spec)!),
      });
      if (!Number.isFinite(forecast.maxUsd)) throw new CouncilAdmissionError("Council could not price the selected stages.");
      const costLine = describeCouncilCost(forecast);
      const refused = councilOverBudget(forecast, rejectOverForecast ? budgetUsd : undefined);
      if (refused !== null) throw new CouncilAdmissionError(refused);
      if (dryRun) {
        write(json ? `${JSON.stringify({ forecast, costLine })}\n` : `${costLine}. No model requests sent.\n`);
        return 0;
      }
      writeErr(`${costLine}\n`);
      built = await (deps.build ?? buildSpecProviders)(config, recipients);
      signal.throwIfAborted();
      for (const [spec, leg] of legs) attestCouncilHandle(leg, built.providers.get(spec));
      if (built.refused.length !== 0) throw new CouncilAdmissionError("Council could not build every selected model.");
      budget.begin(COUNCIL_BUDGET_OWNER, 0, { usd: budgetUsd, timeMs: COUNCIL_TIME_MS });
      const providers = built.providers;
      const complete = (call: CouncilCall) => completeCouncil(config, budget, legs.get(call.spec)!, providers.get(call.spec)!, call, signal);
      const report = await runCouncil({ question, seats, judge, chairman, rank, complete, signal, maxPromptChars: COUNCIL_MAX_PROMPT_CHARS });
      for (const note of report.notes) writeErr(`${note}\n`);
      if (report.judgeError) writeErr(`judge failed: ${report.judgeError}\n`);
      if (json) write(`${JSON.stringify({ ...report, forecast, costLine })}\n`);
      else write(formatCouncilReport(report));
      return councilMembers(report.answers).length === 0 || signal.aborted || report.judgeError !== undefined
        || report.chairman?.error !== undefined ? 1 : 0;
    } catch (error) {
      // Only fixed Council admission reasons can leave this standalone command.
      const message = error instanceof CouncilAdmissionError ? error.message
        : findProviderNotAllowed(error) !== undefined ? "Council provider refused by the current folder policy."
        : "Council admission refused.";
      writeErr(`${message}\n`);
      return 1;
    } finally {
      budget.end(COUNCIL_BUDGET_OWNER);
      if (built) await closeSpecProviders(built.providers);
    }
  }, { role: "Council model" });
}
