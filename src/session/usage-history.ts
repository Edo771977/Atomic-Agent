import type { CompletionUsage } from "../llm/provider/completion-types.js";
import { spendDayKey } from "./daily-spend.js";
import type { CompletionPrice } from "./usage-meter.js";
import { readHistoryText, writeHistoryTransaction, USAGE_HISTORY_MAX_BYTES } from "./usage-history-io.js";
import { knownSecretsFromEnv, maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";

/** Local aggregate counts only: no prompts, replies, paths or session identities. */
export type UsageBilling = "cloud" | "local" | "plan";
export interface UsageHistoryRow {
  billing: UsageBilling;
  providerId: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  /** Provider-reported dollars only. */
  usd: number;
  pricedCalls: number;
  unpricedCalls: number;
  /** Configuration/catalog estimates are separate from reported dollars. */
  estimatedUsd?: number;
  estimatedCalls?: number;
}
export interface UsageHistoryFile { version: 1; days: Record<string, UsageHistoryRow[]> }
export interface UsageHistoryInput {
  providerId: string;
  modelId: string | null;
  usage: CompletionUsage;
  local: boolean;
  plan: boolean;
  price: CompletionPrice;
}
export const USAGE_HISTORY_FILE_NAME = "usage-history.json";
export const USAGE_HISTORY_MAX_DAYS = 400;
export const USAGE_HISTORY_MAX_ROWS = 4000;
export const USAGE_HISTORY_MAX_ROWS_PER_DAY = 100;
export interface UsageHistoryStoreOptions { path: string; resetHourUtc?: () => number; now?: () => number; knownSecrets?: () => readonly KnownSecret[] }

export class UsageHistoryStore {
  constructor(private readonly options: UsageHistoryStoreOptions) {}
  currentDay(): string { return spendDayKey((this.options.now ?? Date.now)(), this.options.resetHourUtc?.() ?? 0); }
  read(): UsageHistoryFile { return readUsageHistory(this.options.path); }

  /** False means not recorded (including lock contention); a failed record is never retried after a rename. */
  record(input: UsageHistoryInput): boolean {
    if (!safeId(input.providerId) || !safeId(input.modelId ?? input.providerId)) return false;
    try {
      const known = this.options.knownSecrets?.() ?? knownSecretsFromEnv();
      input = { ...input, providerId: projectId(input.providerId, known), modelId: projectId(input.modelId ?? input.providerId, known) };
    } catch { return false; }
    const prompt = clean(input.usage.promptTokens);
    const output = clean(input.usage.completionTokens);
    const bill = validNumber(input.usage.costUsd) ? input.usage.costUsd
      : input.price.kind === "priced" && input.price.source === "provider" && validNumber(input.price.usd) ? input.price.usd : undefined;
    if (prompt === 0 && output === 0 && bill === undefined) return false;
    try { return writeHistoryTransaction(this.options.path, () => this.update(input, prompt, output, bill)); }
    catch { return false; /* Optional reporting must not fail a paid completion. */ }
  }

  private update(input: UsageHistoryInput, prompt: number, output: number, bill: number | undefined): string | null {
    // S2: only ENOENT starts a new history; failed reads, malformed and future files are preserved.
    const file = readUsageHistoryForWrite(this.options.path);
    if (file === null) return null;
    const day = this.currentDay();
    const billing: UsageBilling = bill !== undefined && bill > 0 ? "cloud" : input.local ? "local" : input.plan ? "plan" : "cloud";
    const model = input.modelId ?? input.providerId;
    const rows = file.days[day] ?? [];
    const at = rows.findIndex(r => r.billing === billing && r.providerId === input.providerId && r.model === model);
    if (at < 0 && rows.length >= USAGE_HISTORY_MAX_ROWS_PER_DAY) return null;
    const base: UsageHistoryRow = (at >= 0 ? rows[at] : undefined) ?? {
      billing, providerId: input.providerId, model, calls: 0, inputTokens: 0, outputTokens: 0,
      cachedTokens: 0, usd: 0, pricedCalls: 0, unpricedCalls: 0,
    };
    const estimated = bill === undefined && input.price.kind === "priced" && billing === "cloud" && validNumber(input.price.usd) ? input.price.usd : undefined;
    const next: UsageHistoryRow = {
      ...base, calls: base.calls + 1, inputTokens: base.inputTokens + prompt, outputTokens: base.outputTokens + output,
      cachedTokens: base.cachedTokens + Math.min(prompt, clean(input.usage.cachedTokens)),
      usd: base.usd + (bill ?? 0), pricedCalls: base.pricedCalls + (bill !== undefined && billing === "cloud" ? 1 : 0),
      estimatedUsd: (base.estimatedUsd ?? 0) + (estimated ?? 0),
      estimatedCalls: (base.estimatedCalls ?? 0) + (estimated !== undefined ? 1 : 0),
      unpricedCalls: base.unpricedCalls + (billing === "cloud" && bill === undefined && estimated === undefined ? 1 : 0),
    };
    if (!Object.values(next).every(value => typeof value !== "number" || validNumber(value))) return null;
    const nextRows = at >= 0 ? rows.map((r, i) => i === at ? next : r) : [...rows, next];
    const days = { ...file.days, [day]: nextRows };
    const keys = Object.keys(days).sort().slice(-USAGE_HISTORY_MAX_DAYS);
    let rowsKept = keys.reduce((sum, key) => sum + days[key]!.length, 0);
    let text: string;
    for (;;) {
      text = `${JSON.stringify({ version: 1, days: Object.fromEntries(keys.map(key => [key, days[key]])) })}\n`;
      if (rowsKept <= USAGE_HISTORY_MAX_ROWS && Buffer.byteLength(text) <= USAGE_HISTORY_MAX_BYTES) return text;
      const oldest = keys.shift();
      if (oldest === undefined || oldest === day) return null;
      rowsKept -= days[oldest]!.length;
    }
  }
}

/** Lenient report path; never changes the stored file. */
export function readUsageHistory(path: string): UsageHistoryFile {
  try { return parseUsageHistory(JSON.parse(readHistoryText(path))) ?? empty(); }
  catch { return empty(); }
}
export function readUsageHistoryForWrite(path: string): UsageHistoryFile | null {
  let text: string;
  try { text = readHistoryText(path); }
  catch (error) { return (error as NodeJS.ErrnoException)?.code === "ENOENT" ? empty() : null; }
  try { return parseUsageHistory(JSON.parse(text)); }
  catch { return null; }
}
const empty = (): UsageHistoryFile => ({ version: 1, days: {} });

function parseUsageHistory(raw: unknown): UsageHistoryFile | null {
  if (!raw || typeof raw !== "object" || (raw as UsageHistoryFile).version !== 1) return null;
  const source = (raw as UsageHistoryFile).days;
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const keys = Object.keys(source);
  // Accept one overflow day for pruning on the next write.
  if (keys.length > USAGE_HISTORY_MAX_DAYS + 1) return null;
  const days: Record<string, UsageHistoryRow[]> = {};
  let count = 0;
  for (const day of keys) {
    const rows = source[day];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Array.isArray(rows) || rows.length > USAGE_HISTORY_MAX_ROWS_PER_DAY) return null;
    count += rows.length;
    if (count > USAGE_HISTORY_MAX_ROWS) return null;
    const kept: UsageHistoryRow[] = [];
    const unique = new Set<string>();
    for (const value of rows) {
      const row = cleanRow(value);
      if (row === null) return null;
      const key = JSON.stringify([row.billing, row.providerId, row.model]);
      if (unique.has(key)) return null;
      unique.add(key);
      kept.push(row);
    }
    days[day] = kept;
  }
  return { version: 1, days };
}

function cleanRow(value: unknown): UsageHistoryRow | null {
  if (!value || typeof value !== "object") return null;
  const r = value as UsageHistoryRow;
  if (!["cloud", "local", "plan"].includes(r.billing) || !safeId(r.model) || !safeId(r.providerId)) return null;
  for (const field of ["calls", "inputTokens", "outputTokens", "cachedTokens", "usd", "pricedCalls", "unpricedCalls"] as const) {
    if (!validNumber(r[field])) return null;
  }
  for (const field of ["estimatedUsd", "estimatedCalls"] as const) if (r[field] !== undefined && !validNumber(r[field])) return null;
  return { billing: r.billing, providerId: r.providerId, model: r.model, calls: r.calls,
    inputTokens: r.inputTokens, outputTokens: r.outputTokens, cachedTokens: Math.min(r.inputTokens, r.cachedTokens),
    usd: r.usd, pricedCalls: r.pricedCalls, unpricedCalls: r.unpricedCalls,
    estimatedUsd: r.estimatedUsd ?? 0, estimatedCalls: r.estimatedCalls ?? 0 };
}
function validNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}
function clean(value: unknown): number { return validNumber(value) ? value : 0; }
function safeId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value) <= 256
    && !/[\x00-\x1f\x7f-\x9f]/.test(value) && !["__proto__", "prototype", "constructor"].includes(value);
}

/** A deliberately coarse projection: aggregation may merge hidden IDs; counts survive. */
function projectId(value: string, known: readonly KnownSecret[]): string {
  // Schemes, drive roots and UNC references can occur inside provider labels.
  // A rooted POSIX path starts a token; publisher/model remains a readable ID.
  if (/(?:[a-z][a-z0-9+.-]*:\/\/|[a-z]:[\\/]|\\\\|(?:^|[^\p{L}\p{N}._-])[\\/]|^[a-z]:)/iu.test(value)) return "[hidden-id]";
  return maskSecrets(value, known) === value ? value : "[redacted-id]";
}
