import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { knownSecretsFromEnv, maskSecrets, type KnownSecret } from "../../error-reporting/secret-detector.js";

/**
 * Counts observed on successful worker file-tool results (ATO-1700).
 *
 * A worker's own `os.fs.write` / `os.fs.edit` results carry
 * `details.diffstat` like the chat's do (ATO-1187), but they run in the
 * worker's session and never reach the chat's stream. Each worker keeps
 * its list on its result row (`WorkerTaskResult.diffstats`), and
 * the scoped report sums these observations across tasks. They carry no delivery authority.
 */
export interface FileDiffStat {
  /** Project-relative in checkpoints and reports. The write and merge seams also accept absolute paths. */
  path: string;
  added: number;
  removed: number;
}

/** Tools whose ok result carries `details.diffstat` (ATO-1187). */
const DIFFSTAT_TOOLS: ReadonlySet<string> = new Set(["os.fs.write", "os.fs.edit"]);

const MAX_FILES = 256;
const validPath = (path: unknown): path is string => typeof path === "string" && path.length > 0 &&
  Buffer.byteLength(path) <= 4096 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path);

const count = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** The file an ok write/edit changed and its counts, or null. */
export function diffStatOfResult(result: {
  tool: string;
  status: string;
  details?: Record<string, unknown>;
}): FileDiffStat | null {
  if (!DIFFSTAT_TOOLS.has(result.tool) || result.status !== "ok") return null;
  const details = result.details ?? {};
  const path = details.path;
  const raw = details.diffstat;
  if (!validPath(path)) return null;
  if (typeof raw !== "object" || raw === null) return null;
  const { added, removed } = raw as { added?: unknown; removed?: unknown };
  if (!count(added) || !count(removed)) return null;
  return { path, added, removed };
}

/** The list with one more change: a path already on it adds its counts, a new one goes last. */
export function addDiffStat(
  list: readonly FileDiffStat[],
  entry: FileDiffStat,
): FileDiffStat[] {
  const out = list.slice();
  const i = out.findIndex((f) => f.path === entry.path);
  if (i >= 0) {
    const f = out[i]!;
    if (!count(f.added + entry.added) || !count(f.removed + entry.removed)) return out;
    out[i] = {
      path: f.path,
      added: f.added + entry.added,
      removed: f.removed + entry.removed,
    };
  } else if (out.length < MAX_FILES) {
    out.push({ path: entry.path, added: entry.added, removed: entry.removed });
  }
  return out;
}

/**
 * A file list read back from a run checkpoint (ATO-1756): entries that
 * are not a path with two counts are dropped; anything but an array,
 * as in a checkpoint written before the field existed, is no files.
 */
export function readDiffStats(raw: unknown): FileDiffStat[] {
  if (!Array.isArray(raw)) return [];
  let out: FileDiffStat[] = [];
  for (const item of raw.slice(0, MAX_FILES)) {
    if (typeof item !== "object" || item === null) continue;
    const { path, added, removed } = item as Record<string, unknown>;
    if (!validPath(path)) continue;
    if (!count(added) || !count(removed)) continue;
    out = addDiffStat(out, { path, added, removed });
  }
  return out;
}

/** Saved observations are plain project-relative names, including on POSIX. */
export function readStoredDiffStats(raw: unknown): FileDiffStat[] {
  return readDiffStats(raw).filter(({ path }) => !/[\\:]/.test(path) &&
    path.split("/").every(part => part.length > 0 && part !== "." && part !== ".."));
}

/** Every worker's files on one list: one row per path, counts summed. */
export function sumDiffStats(
  rows: readonly { diffstats?: readonly FileDiffStat[] }[],
): FileDiffStat[] {
  let out: FileDiffStat[] = [];
  for (const row of rows) {
    for (const entry of row.diffstats ?? []) out = addDiffStat(out, entry);
  }
  return out;
}

/**
 * A workspace worker's files as the folder has them after the merge:
 * a path inside the workspace becomes the same path inside `realDir`,
 * kept only when the merge wrote it (`applied`, relative to the folder).
 * A file left out of the merge (a conflict, a refused input) did not
 * change in the folder, so it is not shown.
 */
export function rebaseDiffStats(
  stats: readonly FileDiffStat[],
  workspaceDir: string,
  realDir: string,
  applied: readonly string[],
): FileDiffStat[] {
  const merged = new Set(applied);
  const out: FileDiffStat[] = [];
  for (const entry of stats) {
    const rel = relative(workspaceDir, resolve(workspaceDir, entry.path));
    if (rel.length === 0 || rel.startsWith("..") || isAbsolute(rel)) continue;
    if (!merged.has(rel)) continue;
    out.push({ ...entry, path: join(realDir, rel) });
  }
  return out;
}

/** A display path may only identify an existing file in this project. Never read its content. */
export function projectDiffStats(
  stats: readonly FileDiffStat[], root: string, known?: readonly KnownSecret[],
): FileDiffStat[] {
  if (!stats.length) return [];
  const secrets = known ?? knownSecretsFromEnv();
  let physicalRoot: string;
  try { physicalRoot = realpathSync.native(root); } catch { return []; }
  const inside = (path: string) => path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
  const out: FileDiffStat[] = [];
  for (const entry of readDiffStats(stats)) {
    const absolute = resolve(root, entry.path);
    const expected = relative(root, absolute);
    if (!inside(expected) || maskSecrets(entry.path, secrets) !== entry.path) continue;
    try {
      const current = relative(physicalRoot, realpathSync.native(absolute));
      if (current !== expected) continue;
      const path = current.split(sep).join("/");
      if (!validPath(path) || /[\\:]/.test(path) || maskSecrets(path, secrets) !== path) continue;
      out.push({ path, added: entry.added, removed: entry.removed });
    } catch { /* Missing or unresolvable paths have no scoped display name. */ }
  }
  return sumDiffStats([{ diffstats: out }]);
}
