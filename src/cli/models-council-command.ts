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
  askManyModels,
  buildCouncilPrompt,
  councilMembers,
  formatAnswers,
  formatCouncilSummary,
  parseCouncilSummary,
  type CouncilSummary,
  type ModelAnswer,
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
} from "./models-council-admission.js";
import type { ModelsBenchDeps } from "./models-toolcall-bench.js";

const MAX_MEMBERS = 8;
const MAX_QUESTION_CHARS = 8_000;
const COUNCIL_TIME_MS = 120_000;
const OPTIONS_WITH_VALUE = new Set(["--models", "--judge", "--budget-usd"]);
const FLAGS = new Set(["--json", "--council", "--consent"]);
const USAGE =
  'usage: atomic-agent models council "<question>" --models <provider:model>,... --judge <provider:model> --consent --budget-usd <usd> [--json]\n';

interface CouncilOptions {
  question: string;
  members: ModelSpec[];
  judge: ModelSpec;
  budgetUsd: number;
  json: boolean;
}

export interface CouncilReport {
  question: string;
  answers: ModelAnswer[];
  judge: string;
  summary?: CouncilSummary;
  judgeError?: string;
}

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
  const rawBudget = values.get("--budget-usd");
  if (!question || question.length > MAX_QUESTION_CHARS || !rawModels || !rawJudge || !rawBudget
    || !flags.has("--consent") || !/^\d+(?:\.\d+)?$/.test(rawBudget)) return undefined;
  const budgetUsd = Number(rawBudget);
  if (!Number.isFinite(budgetUsd) || budgetUsd <= 0) return undefined;
  const selections = rawModels.split(",");
  if (selections.length > MAX_MEMBERS || [...selections, rawJudge].some(s => !/^[^:,\s]+:[^,\s]+$/.test(s.trim()))) return undefined;
  const members = parseModelSpecs(rawModels, "");
  const judge = parseModelSpecs(rawJudge, "")[0]!;
  if (new Set(members.map(s => s.spec)).size !== members.length) return undefined;
  return { question, members, judge, budgetUsd, json: flags.has("--json") };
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
  const { question, members, judge, budgetUsd, json } = options;
  const config = deps.config ?? getConfig();
  const inherit = currentProviderPolicy();
  const folder = resolveProjectConstraint(config, process.cwd());
  const policy = inherit && folder ? intersectProviderPolicies(inherit, folder) : (inherit ?? folder);
  return runWithProviderPolicy(policy, async () => {
    const totalTime = AbortSignal.timeout(COUNCIL_TIME_MS);
    const signal = deps.signal === undefined ? totalTime : AbortSignal.any([deps.signal, totalTime]);
    const specs = members.some(member => member.spec === judge.spec) ? members : [...members, judge];
    const llm = resolveLlmConfig(config);
    let legs: Map<string, ReturnType<typeof councilLeg>>;
    let built: Awaited<ReturnType<typeof buildSpecProviders>> | undefined;
    const budget = new FusionTurnBudget();
    try {
      signal.throwIfAborted();
      if (effectiveDailyLimitUsd(config.llm?.costTracking?.dailyLimitUsd) !== null) {
        throw new CouncilAdmissionError("Council cannot use the shared daily spend ledger from this command.");
      }
      legs = new Map(specs.map(spec => [spec.spec, councilLeg(config, llm, spec)]));
      built = await (deps.build ?? buildSpecProviders)(config, specs);
      signal.throwIfAborted();
      for (const [spec, leg] of legs) attestCouncilHandle(leg, built.providers.get(spec));
      if (built.refused.length !== 0) throw new CouncilAdmissionError("Council could not build every selected model.");
      budget.begin(COUNCIL_BUDGET_OWNER, 0, { usd: budgetUsd, timeMs: COUNCIL_TIME_MS });
      const providers = built.providers;
      const complete = (spec: string, text: string) => completeCouncil(config, budget, legs.get(spec)!, providers.get(spec)!, text, signal);
      const answers = await askManyModels({ models: members.map(spec => spec.spec), prompt: question, complete });
      const report: CouncilReport = { question, answers, judge: judge.spec };
      const usable = councilMembers(answers);
      if (usable.length === 0) {
        writeErr("every model failed; nothing to judge\n");
      } else if (usable.length === 1) {
        writeErr("only one answer; nothing to compare\n");
      } else if (!signal.aborted) {
        try {
          report.summary = parseCouncilSummary(await complete(judge.spec, buildCouncilPrompt(question, usable)), usable);
        } catch (error) {
          report.judgeError = error instanceof Error ? error.message : "Council judge failed.";
          writeErr(`judge failed: ${report.judgeError}\n`);
        }
      }
      if (json) write(`${JSON.stringify(report)}\n`);
      else {
        write(formatAnswers(answers));
        if (report.summary) write(`\n${formatCouncilSummary(report.summary, judge.spec)}`);
      }
      return usable.length === 0 || signal.aborted || report.judgeError !== undefined ? 1 : 0;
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
