import { knownSecretsFromEnv, type KnownSecret } from "../error-reporting/secret-detector.js";
import { spendDayKey } from "./daily-spend.js";
import { readHistoryText, writeHistoryTransaction, USAGE_HISTORY_MAX_BYTES } from "./usage-history-io.js";
import { foldCompletion, foldToolCall } from "./usage-history-fold.js";
import { noProject, usageProjectRef, usageSessionKey } from "./usage-project-key.js";
import { cleanUsageNumber, projectUsageId, safeUsageId, validUsageNumber } from "./usage-history-projection.js";
import { USAGE_HISTORY_MAX_DAYS, USAGE_HISTORY_MAX_ROWS, USAGE_HISTORY_MAX_ROWS_PER_DAY,
  USAGE_HISTORY_MAX_PROJECTS_PER_DAY, USAGE_HISTORY_MAX_TOOLS_PER_DAY, USAGE_HISTORY_MAX_SESSIONS_PER_DAY,
  type UsageHistoryFile, type UsageHistoryInput, type UsageHistoryRow, type UsageProjectRow, type UsageHistoryContext, type UsageCounts } from "./usage-history-types.js";
export * from "./usage-history-types.js";

export interface UsageHistoryStoreOptions {
  path: string; resetHourUtc?: () => number; now?: () => number;
  knownSecrets?: () => readonly KnownSecret[];
  workingDirOf?: (sessionId: string) => string | null | undefined;
}

/** Local aggregate data only. Callers must authorize the actual owner before recording. */
export class UsageHistoryStore {
  constructor(private readonly options: UsageHistoryStoreOptions) {}
  currentDay(): string { return spendDayKey((this.options.now ?? Date.now)(), this.options.resetHourUtc?.() ?? 0); }
  read(): UsageHistoryFile { return readUsageHistory(this.options.path); }

  /** Capture metadata before inference; this object carries no persistence permission. */
  contextFor(sessionId: string): UsageHistoryContext | undefined {
    if (!safeUsageId(sessionId)) return undefined;
    let dir: string | null | undefined;
    try { dir = this.options.workingDirOf?.(sessionId); } catch { /* unknown project */ }
    return { project: usageProjectRef(dir), sessionKey: usageSessionKey(sessionId) };
  }

  record(input: UsageHistoryInput): boolean {
    if (!safeUsageId(input.providerId) || !safeUsageId(input.modelId ?? input.providerId)) return false;
    try {
      const known = this.options.knownSecrets?.() ?? knownSecretsFromEnv();
      const sanitized = { ...input, providerId: projectUsageId(input.providerId, known), modelId: projectUsageId(input.modelId ?? input.providerId, known) };
      const context = input.context ?? (input.sessionId === undefined ? undefined : this.contextFor(input.sessionId));
      if (context !== undefined && !validContext(context)) return false;
      return this.update((file, day) => foldCompletion(file, { day, input: sanitized,
        project: context?.project ?? noProject(), ...(context ? { sessionKey: context.sessionKey } : {}) }));
    } catch { return false; }
  }

  /** Owner is supplied by a trusted runtime observer, never inferred from tool args/name. */
  recordTool(tool: string, failed: boolean, ownerSessionId?: string, captured?: UsageHistoryContext): boolean {
    if (ownerSessionId === undefined || !safeUsageId(ownerSessionId) || !safeUsageId(tool) || tool === "reply" || tool === "finish") return false;
    try {
      const context = captured ?? this.contextFor(ownerSessionId);
      if (!context || !validContext(context)) return false;
      const name = projectUsageId(tool, this.options.knownSecrets?.() ?? knownSecretsFromEnv());
      return this.update((file, day) => foldToolCall(file, day, name, failed));
    } catch { return false; }
  }

  private update(fold: (file: UsageHistoryFile, day: string) => UsageHistoryFile | null): boolean {
    return writeHistoryTransaction(this.options.path, () => {
      const file = readUsageHistoryForWrite(this.options.path);
      if (file === null) return null;
      const next = fold(file, this.currentDay());
      if (next === null) return null;
      const bounded = pruneUsageHistory(next);
      if (bounded === null || parseUsageHistory(bounded) === null) return null;
      return `${JSON.stringify(bounded)}\n`;
    });
  }
}

const empty = (): UsageHistoryFile => ({ version: 1, days: {} });
export function readUsageHistory(path: string): UsageHistoryFile {
  try { return parseUsageHistory(JSON.parse(readHistoryText(path))) ?? empty(); }
  catch { return empty(); }
}
export function readUsageHistoryForWrite(path: string): UsageHistoryFile | null {
  let text: string;
  try { text = readHistoryText(path); }
  catch (error) { return (error as NodeJS.ErrnoException)?.code === "ENOENT" ? empty() : null; }
  try { return parseUsageHistory(JSON.parse(text)); } catch { return null; }
}

/** Strict bounded v1/v2 reader. v1 migrates only on a successful ordinary write. */
export function parseUsageHistory(raw: unknown): UsageHistoryFile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const file = raw as UsageHistoryFile;
  if (file.version !== 1 && file.version !== 2) return null;
  if (Object.keys(raw).some(key => !["version", "days", "projects", "tools", "sessions"].includes(key))) return null;
  if (!dictionary(file.days)) return null;
  const out: UsageHistoryFile = { version: file.version, days: {} };
  let rowsTotal = 0;
  const allDays = new Set<string>();
  for (const [day, rows] of Object.entries(file.days)) {
    if (!validDay(day) || !Array.isArray(rows) || rows.length > USAGE_HISTORY_MAX_ROWS_PER_DAY) return null;
    const kept: UsageHistoryRow[] = []; const unique = new Set<string>();
    for (const row of rows) {
      if (!dictionary(row) || !billing(row.billing) || !safeUsageId(row.model) || !safeUsageId(row.providerId)) return null;
      const counts = cleanCounts(row); if (!counts) return null;
      const key = JSON.stringify([row.billing, row.providerId, row.model]); if (unique.has(key)) return null; unique.add(key);
      kept.push({ billing: row.billing, model: row.model, providerId: row.providerId, ...counts });
    }
    rowsTotal += kept.length; allDays.add(day); out.days[day] = kept;
  }
  if (file.projects !== undefined) {
    if (!dictionary(file.projects)) return null;
    out.projects = {};
    for (const [day, rows] of Object.entries(file.projects)) {
      if (!validDay(day) || !Array.isArray(rows) || rows.length > USAGE_HISTORY_MAX_PROJECTS_PER_DAY) return null;
      const kept: UsageProjectRow[] = []; const unique = new Set<string>();
      for (const row of rows) {
        if (!dictionary(row) || !billing(row.billing) || !projectKey(row.project)) return null;
        const label = projectLabel(row.project);
        if (row.label !== label) return null;
        const counts = cleanCounts(row); if (!counts) return null;
        const key = `${row.billing}:${row.project}`; if (unique.has(key)) return null; unique.add(key);
        kept.push({ billing: row.billing, project: row.project, label, ...counts });
      }
      rowsTotal += kept.length; allDays.add(day); out.projects[day] = kept;
    }
  }
  if (file.tools !== undefined) {
    if (!dictionary(file.tools)) return null;
    out.tools = {};
    for (const [day, tools] of Object.entries(file.tools)) {
      if (!validDay(day) || !dictionary(tools) || Object.keys(tools).length > USAGE_HISTORY_MAX_TOOLS_PER_DAY) return null;
      const kept: Record<string, { calls: number; errors: number }> = {};
      for (const [name, count] of Object.entries(tools)) {
        if (!safeUsageId(name) || projectUsageId(name, []) !== name || name === "reply" || name === "finish" || !dictionary(count)
          || !validUsageNumber(count.calls) || !Number.isInteger(count.calls) || !validUsageNumber(count.errors)
          || !Number.isInteger(count.errors) || count.errors > count.calls) return null;
        kept[name] = { calls: count.calls, errors: count.errors };
      }
      allDays.add(day); out.tools[day] = kept;
    }
  }
  if (file.sessions !== undefined) {
    if (!dictionary(file.sessions)) return null;
    out.sessions = {};
    for (const [day, sessions] of Object.entries(file.sessions)) {
      if (!validDay(day) || !Array.isArray(sessions) || sessions.length > USAGE_HISTORY_MAX_SESSIONS_PER_DAY
        || sessions.some(key => typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key)) || new Set(sessions).size !== sessions.length) return null;
      allDays.add(day); out.sessions[day] = [...sessions];
    }
  }
  return allDays.size <= USAGE_HISTORY_MAX_DAYS + 1 && rowsTotal <= USAGE_HISTORY_MAX_ROWS ? out : null;
}

export function pruneUsageHistory(file: UsageHistoryFile): UsageHistoryFile | null {
  const keys = [...new Set([Object.keys(file.days), Object.keys(file.projects ?? {}), Object.keys(file.tools ?? {}), Object.keys(file.sessions ?? {})].flat())]
    .sort().slice(-USAGE_HISTORY_MAX_DAYS);
  for (;;) {
    const pick = <T>(map: Record<string, T>): Record<string, T> => Object.fromEntries(keys.filter(key => Object.hasOwn(map, key)).map(key => [key, map[key]!]));
    const out: UsageHistoryFile = { version: 2, days: pick(file.days),
      ...(file.projects ? { projects: pick(file.projects) } : {}), ...(file.tools ? { tools: pick(file.tools) } : {}), ...(file.sessions ? { sessions: pick(file.sessions) } : {}) };
    const rows = Object.values(out.days).reduce((sum, values) => sum + values.length, 0) + Object.values(out.projects ?? {}).reduce((sum, values) => sum + values.length, 0);
    if (rows <= USAGE_HISTORY_MAX_ROWS && Buffer.byteLength(JSON.stringify(out)) + 1 <= USAGE_HISTORY_MAX_BYTES) return out;
    if (keys.length <= 1) return null;
    keys.shift();
  }
}

function cleanCounts(row: Record<string, unknown>): UsageCounts | null {
  for (const key of ["calls", "inputTokens", "outputTokens", "cachedTokens", "usd", "pricedCalls", "unpricedCalls"] as const) if (!validUsageNumber(row[key])) return null;
  for (const key of ["estimatedUsd", "estimatedCalls"] as const) if (row[key] !== undefined && !validUsageNumber(row[key])) return null;
  return { calls: row.calls as number, inputTokens: row.inputTokens as number, outputTokens: row.outputTokens as number,
    cachedTokens: Math.min(row.inputTokens as number, row.cachedTokens as number), usd: row.usd as number,
    pricedCalls: row.pricedCalls as number, unpricedCalls: row.unpricedCalls as number,
    estimatedUsd: cleanUsageNumber(row.estimatedUsd), estimatedCalls: cleanUsageNumber(row.estimatedCalls) };
}
function dictionary(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function validDay(day: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(day); }
function billing(value: unknown): value is "cloud" | "local" | "plan" { return value === "cloud" || value === "local" || value === "plan"; }
function projectKey(value: unknown): value is string { return value === "-" || typeof value === "string" && /^[a-f0-9]{64}$/.test(value); }
function projectLabel(key: string): string { return key === "-" ? "(no project)" : `project-${key.slice(0, 12)}`; }
function validContext(value: UsageHistoryContext): boolean { return /^[a-f0-9]{64}$/.test(value.sessionKey) && projectKey(value.project?.key) && value.project.label === projectLabel(value.project.key); }
