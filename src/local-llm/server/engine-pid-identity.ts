import { windowsProcess, windowsStopLabel } from "../../native/windows-process.js";
import { readWindowsEngineIdentity } from "./windows-engine-identity.js";
import { remainingStopMs, withinStopDeadline } from "./engine-stop-budget.js";
import { resolvePidFilePath, resolveEmbeddingPidFilePath, resolveServerBinPath, resolveVersionFilePath } from "../backend-paths.js";
import type { ChildProcess } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { existsSync, appendFileSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { readCoreProcessIdentityAsync, type CoreProcessIdentity } from "../core/core-process-identity.js";
import { PENDING_EXIT_MAX_AGE_MS } from "../core/core-pending-exit.js";

import { findPortHolder, type PortHolder, readExecutablePath, runCommand, type RunCommand } from "./port-holder.js";

/** Signal only a registered process with a verified matching start identity. */

export type ReadImage = (pid: number) => Promise<string | null>;

export interface RecordedEnginePid extends CoreProcessIdentity {
  pid: number;
  recordedAtMs?: number;
}
export interface EnginePidDeps {
  deadlineMs?: number;
  platform?: NodeJS.Platform;
  selfPid?: number;
  parentPid?: number;
  record?: RecordedEnginePid;
  readImage?: ReadImage;
  readIdentity?: (pid: number) => Promise<CoreProcessIdentity>;
}
export type EnginePidVerdict =
  | { signal: true }
  | { signal: false; why: "self" | "parent" | "not-engine" | "different" | "unknown"; image: string | null };

/** Same reader as W4.1/#327, with the executable path and a second start check. */
export async function readEngineIdentity(pid: number, platform = process.platform, timeoutMs = 3000): Promise<CoreProcessIdentity> {
  if (platform === "win32") return readWindowsEngineIdentity(pid, timeoutMs);
  const before = await readCoreProcessIdentityAsync(pid, platform);
  const executable = await readExecutablePath(pid, runCommand, platform, undefined).catch(() => null);
  const after = await readCoreProcessIdentityAsync(pid, platform);
  if (!sameStart(before, after, platform)) return {};
  return { ...after, ...(executable ? { pidExecutable: executable } : {}) };
}
function sameStart(a: CoreProcessIdentity, b: CoreProcessIdentity, platform: NodeJS.Platform): boolean {
  if (a.pidStartId !== undefined || b.pidStartId !== undefined) {
    return typeof a.pidStartId === "string" && a.pidStartId.length > 0 && a.pidStartId === b.pidStartId;
  }
  return typeof a.pidStartTimeMs === "number" && Number.isFinite(a.pidStartTimeMs) && a.pidStartTimeMs > 0 &&
    typeof b.pidStartTimeMs === "number" && Number.isFinite(b.pidStartTimeMs) &&
    Math.abs(a.pidStartTimeMs - b.pidStartTimeMs) <= (platform === "linux" ? 10 : 0);
}
function canonicalImage(path: string): string {
  try { return realpathSync.native(path); } catch { return path; }
}
function sameImage(a: string, b: string, platform: NodeJS.Platform): boolean {
  a = canonicalImage(a); b = canonicalImage(b);
  return platform === "win32" ? a.replaceAll("\\", "/").toLowerCase() === b.replaceAll("\\", "/").toLowerCase() : a === b;
}
function relocatedImage(expected: string, image: string, platform: NodeJS.Platform): boolean {
  const original = image.replace(/ \(deleted\)$/, "");
  if (original !== image && sameImage(expected, original, platform)) return true;
  const previousBackend = platform === "win32" ? /([\\/])backend\.old([\\/])/gi : /([\\/])backend\.old([\\/])/g;
  const installed = original.replace(previousBackend, "$1backend$2");
  return installed !== original && sameImage(expected, installed, platform);
}
export function readRecordedEnginePid(pidPath: string): RecordedEnginePid | undefined {
  try {
    const record: unknown = JSON.parse(readFileSync(`${pidPath}.identity.json`, "utf8"));
    if (!record || typeof record !== "object" || !("pid" in record) || !Number.isSafeInteger(record.pid) || Number(record.pid) <= 0) return undefined;
    return record as RecordedEnginePid;
  } catch { return undefined; }
}
export function writeRecordedEnginePid(pidPath: string, record: RecordedEnginePid): void {
  writeFileSync(`${pidPath}.identity.json`, JSON.stringify(record), { mode: 0o600 });
}
/** Remove only this instance's tracking, including a partially registered child. */
export function removeEnginePidFiles(pidPath: string, pid: number): void {
  try {
    if (readFileSync(pidPath, "utf8").trim() !== String(pid)) return;
    unlinkSync(pidPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return;
  }
  try { if (readRecordedEnginePid(pidPath)?.pid === pid) unlinkSync(`${pidPath}.identity.json`); }
  catch { /* already gone or cannot remove */ }
}
interface OwnedEngineChild {
  child: ChildProcess;
  deadline: number;
  attempt: number;
  timer?: ReturnType<typeof setTimeout>;
  refreshing?: Promise<boolean>;
}
// Process-local authority comes only from the actual spawn handle, never a PID
// file. Exit clears it; it cannot be reconstructed after this process restarts.
const ownedChildren = new Map<string, OwnedEngineChild>();
const RETRY_DELAYS_MS = [100, 250, 500, 1000, 2000, 4000, 8000, 16000, 30000];
function childKey(pidPath: string): string {
  const path = join(canonicalImage(dirname(pidPath)), basename(pidPath));
  return process.platform === "win32" ? path.replaceAll("\\", "/").toLowerCase() : path;
}
export function ownedEngineChild(pidPath: string, pid: number): ChildProcess | undefined {
  const child = ownedChildren.get(childKey(pidPath))?.child;
  return child?.pid === pid && child.exitCode === null && child.signalCode === null ? child : undefined;
}
function rememberEngineChild(pidPath: string, child: ChildProcess): void {
  const key = childKey(pidPath);
  const previous = ownedChildren.get(key);
  if (previous?.timer) clearTimeout(previous.timer);
  const owned: OwnedEngineChild = { child, deadline: Date.now() + 90_000, attempt: 0 };
  ownedChildren.set(key, owned);
  child.once("exit", () => {
    if (owned.timer) clearTimeout(owned.timer);
    if (ownedChildren.get(key) === owned) ownedChildren.delete(key);
  });
}
/** Read again after readiness; concurrent retry/readiness probes share one read. */
export async function refreshEngineChildIdentity(pidPath: string): Promise<boolean> {
  const owned = ownedChildren.get(childKey(pidPath));
  const pid = owned?.child.pid;
  if (!owned || !pid || !ownedEngineChild(pidPath, pid)) return false;
  if (owned.refreshing) return owned.refreshing;
  const refresh = async () => {
    const before = readRecordedEnginePid(pidPath);
    if (before?.pid !== pid) return false;
    if (sameStart(before, before, process.platform)) return true;
    const current = await readEngineIdentity(pid);
    if (!ownedEngineChild(pidPath, pid) || readRecordedEnginePid(pidPath)?.pid !== pid) return false;
    if (!sameStart(current, current, process.platform)) return false;
    writeRecordedEnginePid(pidPath, { ...before, ...current, pid });
    return true;
  };
  owned.refreshing = refresh();
  try { return await owned.refreshing; }
  finally { delete owned.refreshing; }
}
function scheduleChildIdentityRetry(pidPath: string): void {
  const owned = ownedChildren.get(childKey(pidPath));
  const pid = owned?.child.pid;
  const record = readRecordedEnginePid(pidPath);
  if (!owned || !pid || !ownedEngineChild(pidPath, pid) || owned.timer ||
      Date.now() >= owned.deadline || owned.attempt >= RETRY_DELAYS_MS.length ||
      (record && sameStart(record, record, process.platform))) return;
  owned.timer = setTimeout(() => {
    delete owned.timer;
    void refreshEngineChildIdentity(pidPath).catch(() => false).then(complete => {
      if (!complete) scheduleChildIdentityRetry(pidPath);
    });
  }, RETRY_DELAYS_MS[owned.attempt++]!);
  owned.timer.unref();
}

/** Called only for the child just spawned from the known managed executable. */
export async function recordEnginePid(pidPath: string, pid: number, executable: string, child?: ChildProcess): Promise<void> {
  if (child?.pid === pid) rememberEngineChild(pidPath, child);
  // Tracking exists before any bounded OS probe (including a cold PowerShell).
  const initial: RecordedEnginePid = { pid, pidExecutable: canonicalImage(executable), recordedAtMs: Date.now() };
  const file = `${pidPath}.identity.json`;
  writeFileSync(file, JSON.stringify(initial), { mode: 0o600 });
  const current = await readEngineIdentity(pid);
  // Missing/mismatched image evidence cannot erase a child we just launched.
  // Without a readable start identity this remains tracked but cannot be killed.
  writeFileSync(file, JSON.stringify({ ...initial, ...current, pid }), { mode: 0o600 });
  scheduleChildIdentityRetry(pidPath);
}
export async function judgeEnginePid(pid: number, deps: EnginePidDeps = {}): Promise<EnginePidVerdict> {
  if (pid === (deps.selfPid ?? process.pid)) return { signal: false, why: "self", image: null };
  if (pid === (deps.parentPid ?? process.ppid)) return { signal: false, why: "parent", image: null };
  if (!Number.isSafeInteger(pid) || pid <= 0) return { signal: false, why: "unknown", image: null };
  const platform = deps.platform ?? process.platform;
  let current: CoreProcessIdentity;
  try { current = await withinStopDeadline(() => (deps.readIdentity ?? ((p: number) => readEngineIdentity(p, platform, remainingStopMs(deps.deadlineMs, 3000))))(pid), deps.deadlineMs, {}); }
  catch { current = {}; }
  const image = current.pidExecutable ?? null;
  if (image !== null && !isEngineImage(image)) return { signal: false, why: "not-engine", image };
  const expected = deps.record;
  if (!expected || expected.pid !== pid) return { signal: false, why: "unknown", image };
  // Linux boot UUID/start ticks do not move when btime is wall-clock corrected.
  // Compare derived epoch times only when that pair is not available on both sides.
  const hasStartIds = typeof expected.pidStartId === "string" && expected.pidStartId.length > 0 &&
    typeof current.pidStartId === "string" && current.pidStartId.length > 0;
  if ((expected.pidStartId && current.pidStartId && expected.pidStartId !== current.pidStartId) ||
    (!hasStartIds && typeof expected.pidStartTimeMs === "number" && typeof current.pidStartTimeMs === "number" &&
      Number.isFinite(expected.pidStartTimeMs) && Number.isFinite(current.pidStartTimeMs) &&
      Math.abs(expected.pidStartTimeMs - current.pidStartTimeMs) > (platform === "linux" ? 10 : 0))) {
    return { signal: false, why: "different", image };
  }
  // Start identity names the running instance; backend updates can move or
  // unlink its executable without starting a different process.
  if (sameStart(expected, current, platform)) return { signal: true };
  if (typeof expected.pidExecutable === "string" && image !== null &&
      !sameImage(expected.pidExecutable, image, platform) && !relocatedImage(expected.pidExecutable, image, platform)) {
    return { signal: false, why: "different", image };
  }
  return { signal: false, why: "unknown", image };
}
export function recordedEngineHolderIdentity(pid: number, dataDir: string): EnginePidDeps | null {
  for (const path of [resolvePidFilePath(dataDir), resolveEmbeddingPidFilePath(dataDir)]) {
    const record = readRecordedEnginePid(path);
    if (record?.pid === pid) return { record };
  }
  return null;
}
/** Shared by reclaim and stop diagnostics: previous paths need recorded proof. */
export function findRegisteredEnginePortHolder(port: number, deadlineMs?: number, requireSingleOwner = false): Promise<PortHolder | null> {
  return withinStopDeadline(() => findPortHolder(port, { requireSingleOwner, timeoutMs: () => remainingStopMs(deadlineMs, 3000), verifyRelocation: async (pid, dataDir) => {
    const identity = recordedEngineHolderIdentity(pid, dataDir);
    return identity !== null && (await judgeEnginePid(pid, { ...identity, deadlineMs })).signal;
  } }), deadlineMs, null);
}

/** Stop-time recovery is limited to an incomplete record for this installation. */
export async function engineStopIdentity(pid: number, pidPath: string, dataDir: string, deps: EnginePidDeps = {}): Promise<EnginePidDeps> {
  if (process.platform !== "win32") return deps;
  const deadlineMs = deps.deadlineMs ?? Date.now() + 10_000;
  const readIdentity = (p: number) => withinStopDeadline(() => (deps.readIdentity ?? ((id: number) => readEngineIdentity(id, process.platform, remainingStopMs(deadlineMs))))(p), deadlineMs, {});
  const fallback = { ...deps, deadlineMs, readIdentity };
  const record = readRecordedEnginePid(pidPath);
  if (!record || record.pid !== pid || sameStart(record, record, "win32")) return fallback;
  const bin = resolveServerBinPath(dataDir, "llama-server.exe");
  if (!existsSync(resolveVersionFilePath(dataDir)) || typeof record.pidExecutable !== "string" ||
      !sameImage(record.pidExecutable, bin, "win32")) return fallback;
  let original: string;
  let recordedAt: number;
  try {
    original = readFileSync(`${pidPath}.identity.json`, "utf8");
    const stat = statSync(`${pidPath}.identity.json`);
    recordedAt = record.recordedAtMs ?? Math.min(stat.mtimeMs, stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs);
  } catch { return fallback; }
  const acceptable = (current: CoreProcessIdentity) => sameStart(current, current, "win32") &&
    typeof current.pidStartTimeMs === "number" && current.pidStartTimeMs <= recordedAt &&
    typeof current.pidExecutable === "string" && sameImage(current.pidExecutable, bin, "win32");
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = await readIdentity(pid);
    if (acceptable(current)) {
      const latest = await readIdentity(pid);
      if (acceptable(latest) && sameStart(current, latest, "win32")) {
        try {
          process.kill(pid, 0);
          if (readFileSync(pidPath, "utf8").trim() !== String(pid) ||
              readFileSync(`${pidPath}.identity.json`, "utf8") !== original) return fallback;
          const recovered = { ...record, ...latest, pid };
          writeRecordedEnginePid(pidPath, recovered);
          return { ...fallback, record: recovered, readIdentity: async () => latest };
        } catch { return fallback; }
      }
    }
    if (attempt === 0 && remainingStopMs(deadlineMs) > 0) await new Promise(resolve => setTimeout(resolve, Math.min(250, remainingStopMs(deadlineMs) / 4)));
  }
  return fallback;
}
/** Unknown identity never permits a signal; retain it only for the existing ten-minute ceiling. */
export type EngineStopCheck = { allowed: true } | { allowed: false; verdict: Extract<EnginePidVerdict, { signal: false }>; discarded: boolean };
export async function inspectEnginePidStop(pid: number, pidPath: string, logPath: string, deps: EnginePidDeps = {}): Promise<EngineStopCheck> {
  if (ownedEngineChild(pidPath, pid)) return { allowed: true };
  const verdict = await judgeEnginePid(pid, { ...deps, record: deps.record ?? readRecordedEnginePid(pidPath) });
  if (verdict.signal) return { allowed: true };
  let discarded = false;
  let drop = verdict.why !== "unknown";
  try { drop ||= Date.now() - statSync(pidPath).mtimeMs > PENDING_EXIT_MAX_AGE_MS; } catch { /* retain unknown */ }
  if (drop) {
    try {
      if (readFileSync(pidPath, "utf8").trim() === String(pid)) {
        unlinkSync(pidPath);
        discarded = true;
        const record = readRecordedEnginePid(pidPath);
        if (record?.pid === pid) unlinkSync(`${pidPath}.identity.json`);
      }
    } catch { /* changed or already gone */ }
  }
  noteSkippedStop(logPath, pid, verdict);
  return { allowed: false, verdict, discarded };
}
/** Compatibility boolean for callers that only need the signal gate. */
export async function dropNonEnginePid(pid: number, pidPath: string, logPath: string, deps: EnginePidDeps = {}): Promise<boolean> {
  return !(await inspectEnginePidStop(pid, pidPath, logPath, deps)).allowed;
}
export function noteSkippedStop(logPath: string, pid: number, verdict: Extract<EnginePidVerdict, { signal: false }>): void {
  // Fixed diagnostics: no executable paths or process-supplied text.
  const label = verdict.why === "unknown" && !verdict.image ? windowsStopLabel(pid) : undefined;
  const hint = label ? " (later snapshot: " + label + ")" : "";
  try { appendFileSync(logPath, `\n[atomic-agent] stop: recorded pid ${pid}: ${verdict.why}; not signalled${hint}\n`); }
  catch { /* best effort */ }
}

/**
 * A llama-server binary, by its last path segment: `llama-server`,
 * `llama-server.exe` (any case), or Linux's `llama-server (deleted)` when
 * the file was replaced by a backend update while it ran.
 */
export function isEngineImage(image: string): boolean {
  const name = baseName(image)
    .trim()
    .replace(/ \(deleted\)$/, "")
    .toLowerCase();
  return name === "llama-server" || name === "llama-server.exe";
}

function baseName(image: string): string {
  const parts = image.split(/[/\\]/);
  return parts[parts.length - 1] ?? image;
}

/**
 * The image of `pid`: on Windows `tasklist` first (it answers in well
 * under a second, where a cold PowerShell can take several), then the
 * CIM executable path; elsewhere the port holder's reader (`/proc/<pid>/exe`
 * on Linux, `ps -o comm=` on macOS).
 */
export async function readProcessImage(
  pid: number,
  platform: NodeJS.Platform = process.platform,
  run: RunCommand = runCommand,
): Promise<string | null> {
  if (platform === "win32") {
    const row = run === runCommand ? windowsProcess(pid) : undefined;
    if (row !== undefined) return row ? basename(row.pidExecutable) : null;
    const out = await run("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
    const name = out && out.code === 0 ? parseTasklistImage(out.stdout, pid) : null;
    if (name) return name;
  }
  return readExecutablePath(pid, run, platform, undefined);
}

/** `tasklist /FO CSV /NH` row: `"llama-server.exe","4242","Console","1","1,234 K"`. */
export function parseTasklistImage(stdout: string, pid: number): string | null {
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^"([^"]+)","(\d+)"/.exec(line.trim());
    if (m && Number(m[2]) === pid) return m[1]!;
  }
  return null;
}
