import { cleanUsageNumber as cleanNumber, validUsageNumber } from "./usage-history-projection.js";
import {
  USAGE_HISTORY_MAX_PROJECTS_PER_DAY,
  USAGE_HISTORY_MAX_SESSIONS_PER_DAY,
  USAGE_HISTORY_MAX_TOOLS_PER_DAY,
  USAGE_HISTORY_MAX_ROWS_PER_DAY,
  type UsageBilling,
  type UsageCounts,
  type UsageHistoryFile,
  type UsageHistoryInput,
  type UsageHistoryRow,
  type UsageProjectRef,
  type UsageProjectRow,
} from "./usage-history-types.js";

/**
 * Pure folds of one event into the history (ATO-2352, ATO-2442): a
 * completion into the model, project and session sections of its day,
 * a tool call into the tool section. The store reads, folds, writes.
 *
 * Only provider-reported dollars add to `usd`; configuration/catalog
 * estimates have separate fields. Missing cloud bills are not $0.
 * Positive reported bills override a purported free serving class.
 */
export interface CompletionFold {
  day: string;
  input: UsageHistoryInput;
  /** The project the call is filed under. */
  project: UsageProjectRef;
  /** The session's SHA-256 key, when the call belongs to one. */
  sessionKey?: string;
}

/** A bill-only completion still counts; a completion with neither tokens nor bill does not. */
export function foldCompletion(file: UsageHistoryFile, fold: CompletionFold): UsageHistoryFile | null {
  const promptTokens = cleanNumber(fold.input.usage.promptTokens);
  const output = cleanNumber(fold.input.usage.completionTokens);
  const { day, input, project } = fold;
  const bill = validUsageNumber(input.usage.costUsd) ? input.usage.costUsd
    : input.price.kind === "priced" && input.price.source === "provider" && validUsageNumber(input.price.usd) ? input.price.usd : undefined;
  if (promptTokens === 0 && output === 0 && bill === undefined) return null;
  const billing: UsageBilling = bill !== undefined && bill > 0 ? "cloud" : input.local ? "local" : input.plan ? "plan" : "cloud";
  const estimated = bill === undefined && input.price.kind === "priced" && billing === "cloud" && validUsageNumber(input.price.usd) ? input.price.usd : undefined;
  const add = (base: UsageCounts): UsageCounts => ({
    calls: base.calls + 1,
    inputTokens: base.inputTokens + promptTokens,
    outputTokens: base.outputTokens + output,
    cachedTokens: base.cachedTokens + Math.min(promptTokens, cleanNumber(input.usage.cachedTokens)),
    usd: base.usd + (bill ?? 0),
    pricedCalls: base.pricedCalls + (bill !== undefined && billing === "cloud" ? 1 : 0),
    estimatedUsd: (base.estimatedUsd ?? 0) + (estimated ?? 0),
    estimatedCalls: (base.estimatedCalls ?? 0) + (estimated !== undefined ? 1 : 0),
    // A per-token cloud call without a price is the only "unknown cost".
    unpricedCalls: base.unpricedCalls + (billing === "cloud" && bill === undefined && estimated === undefined ? 1 : 0),
  });

  const model = input.modelId ?? input.providerId;
  const rows = upsert<UsageHistoryRow>(
    file.days[day] ?? [],
    (r) => r.billing === billing && r.providerId === input.providerId && r.model === model,
    (base) => ({ billing, providerId: input.providerId, model, ...add(base ?? ZERO) }),
    USAGE_HISTORY_MAX_ROWS_PER_DAY,
  );
  if (rows === null) return null;
  const projectRows = upsert<UsageProjectRow>(
    file.projects?.[day] ?? [],
    (r) => r.billing === billing && r.project === project.key,
    (base) => ({ billing, project: project.key, label: project.label, ...add(base ?? ZERO) }),
    USAGE_HISTORY_MAX_PROJECTS_PER_DAY,
  );
  const next: UsageHistoryFile = {
    ...file, version: 2,
    days: { ...file.days, [day]: rows },
    ...(projectRows === null ? {} : { projects: { ...file.projects, [day]: projectRows } }),
  };
  if (fold.sessionKey !== undefined) {
    const seen = file.sessions?.[day] ?? [];
    if (!seen.includes(fold.sessionKey) && seen.length < USAGE_HISTORY_MAX_SESSIONS_PER_DAY) {
      next.sessions = { ...file.sessions, [day]: [...seen, fold.sessionKey] };
    }
  }
  return rows.every(row => Object.values(row).every(value => typeof value !== "number" || validUsageNumber(value))) ? next : null;
}

/** One finished tool call. `null` for a turn-ending tool, or when the day already holds the most tools it keeps. */
export function foldToolCall(
  file: UsageHistoryFile,
  day: string,
  tool: string,
  failed: boolean,
): UsageHistoryFile | null {
  const name = tool.trim();
  if (name === "" || UNCOUNTED_TOOLS.has(name)) return null;
  const tools = file.tools?.[day] ?? {};
  const base = Object.hasOwn(tools, name) ? tools[name] : undefined;
  if (base === undefined && Object.keys(tools).length >= USAGE_HISTORY_MAX_TOOLS_PER_DAY) return null;
  const count = { calls: (base?.calls ?? 0) + 1, errors: (base?.errors ?? 0) + (failed ? 1 : 0) };
  if (!Object.values(count).every(validUsageNumber)) return null;
  return { ...file, version: 2, tools: { ...file.tools, [day]: { ...tools, [name]: count } } };
}

/**
 * The turn's own ends (`TERMINAL_TOOL_NAMES` in agent/step/step-inference.ts):
 * every turn has one, so counting them would only drown the real tools.
 */
const UNCOUNTED_TOOLS = new Set(["reply", "finish"]);

const ZERO: UsageCounts = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  usd: 0,
  pricedCalls: 0,
  unpricedCalls: 0,
};

/** Replace the matching row, or append one while under `cap` (else fold into nothing new). */
function upsert<T>(rows: readonly T[], match: (r: T) => boolean, build: (base: T | undefined) => T, cap: number): T[] | null {
  const at = rows.findIndex(match);
  if (at >= 0) return rows.map((r, i) => (i === at ? build(r) : r));
  if (rows.length >= cap) return null;
  return [...rows, build(undefined)];
}
