import type { CompletionUsage } from "../llm/provider/completion-types.js";
import type { CompletionPrice } from "./usage-meter.js";

/**
 * The shape of `<stateDir>/usage-history.json` (ATO-2352, ATO-2442).
 *
 * Valid v1 files migrate under the existing write mutex to v2 when
 * new counts are recorded. The shipped v1 writer refuses v2 rather
 * than silently dropping the added sections. Invalid/future files
 * remain untouched. Optional sections distinguish uncollected data.
 *
 * Counts and projected model/tool labels, opaque project labels and
 * hashed session keys only: no prompt, reply, arguments or full path.
 */
export type UsageBilling = "cloud" | "local" | "plan";

/** What every kind of row adds up. */
export interface UsageCounts {
  calls: number;
  /** Prompt tokens, cached ones included. */
  inputTokens: number;
  outputTokens: number;
  /** Prompt tokens served from the provider's cache (a subset of `inputTokens`). */
  cachedTokens: number;
  usd: number;
  pricedCalls: number;
  unpricedCalls: number;
  estimatedUsd?: number;
  estimatedCalls?: number;
}

export interface UsageHistoryRow extends UsageCounts {
  billing: UsageBilling;
  providerId: string;
  /** The served model id, else the provider id when the service named none. */
  model: string;
}

/** One project's tokens for one day and billing kind (ATO-2442). */
export interface UsageProjectRow extends UsageCounts {
  billing: UsageBilling;
  /** SHA-256 of the canonical project path; `-` for calls outside any chat. */
  project: string;
  /** Opaque project label, never the folder's own name. */
  label: string;
}

/** Tool calls of one tool on one day (ATO-2442). */
export interface UsageToolCount {
  calls: number;
  errors: number;
}

export interface UsageHistoryFile {
  version: 1 | 2;
  /** `YYYY-MM-DD` (the spend day, same reset hour as the daily ceiling) → rows. */
  days: Record<string, UsageHistoryRow[]>;
  /** Day → tokens per project folder. Absent in a file from before ATO-2442. */
  projects?: Record<string, UsageProjectRow[]>;
  /** Day → tool name → calls. Absent in a file from before ATO-2442. */
  tools?: Record<string, Record<string, UsageToolCount>>;
  /** Day → SHA-256 keys of sessions that made a model call that day. */
  sessions?: Record<string, string[]>;
}

export interface UsageHistoryInput {
  providerId: string;
  modelId: string | null;
  /** The completion's tokens: the usage block, or a local server's timings. */
  usage: CompletionUsage;
  local: boolean;
  plan: boolean;
  price: CompletionPrice;
  /** The chat the call belongs to, when there is one (ATO-2442). */
  sessionId?: string;
  /** Captured by the runtime before inference; data, never an authorization. */
  context?: UsageHistoryContext;
}

/** Where a session's calls are filed: a project folder, or none. */
export interface UsageProjectRef {
  key: string;
  label: string;
}

export interface UsageHistoryContext { project: UsageProjectRef; sessionKey: string }

export const USAGE_HISTORY_FILE_NAME = "usage-history.json";
/** Days kept; older days are dropped on the next write. */
export const USAGE_HISTORY_MAX_DAYS = 400;
export const USAGE_HISTORY_MAX_ROWS = 4000;
export const USAGE_HISTORY_MAX_ROWS_PER_DAY = 100;
/** Distinct tools kept per day; a runaway MCP catalogue cannot grow the file without bound. */
export const USAGE_HISTORY_MAX_TOOLS_PER_DAY = 300;
/** Project/billing rows kept per day across all billing kinds. */
export const USAGE_HISTORY_MAX_PROJECTS_PER_DAY = 200;
/** Distinct sessions kept per day. */
export const USAGE_HISTORY_MAX_SESSIONS_PER_DAY = 5000;
/** The project key of calls that belong to no chat (memory upkeep, side calls). */
export const USAGE_NO_PROJECT_KEY = "-";
