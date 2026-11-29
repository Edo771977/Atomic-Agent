import { constants } from "node:fs";
import { access, lstat, open, readFile, readdir, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, parse } from "node:path";
import { resolveUserPath } from "../os/expand-home.js";

export const GIT_LOCAL_INSPECTION_ENTRIES = 200_000;
export interface GitLocalInspection {
  entryLimit?: number;
  approveIncomplete?: () => Promise<void>;
  /** Known regular children inherit an admitted physical parent; callers retain exact-file guards here. */
  checkRegularFile?: (path: string) => boolean;
  /** Owned by one dispatch operation, never shared across calls or sessions. */
  cache?: Map<string, { unchanged: () => Promise<boolean> }>;
}

async function fingerprint(path: string): Promise<string | null> {
  try {
    const info = await lstat(path, { bigint: true });
    return `${info.dev}:${info.ino}:${info.mode}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error("Cannot inspect local Git metadata snapshot");
  }
}

/** Inspect real links and selectors; known regular files need no per-file stat/realpath. */
export async function checkLocalGitSource(
  url: string,
  repoRoot: string,
  check: (path: string) => Promise<void>,
  inspection: GitLocalInspection = {},
): Promise<void> {
  const drive = process.platform === "win32" && /^[A-Za-z]:[\\/]/.test(url);
  if (process.platform === "win32" && /^[A-Za-z]:(?![\\/])/.test(url)) throw new Error("Drive-relative local Git sources are refused");
  if (!drive && (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || !isAbsolute(url) && /^[^/\\]+:/.test(url))) return;
  const key = `${repoRoot}\0${url}`;
  const cached = inspection.cache?.get(key);
  if (cached && await cached.unchanged()) return;
  inspection.cache?.delete(key);
  const watched = new Map<string, string | null>();
  const watch = async (path: string): Promise<void> => {
    if (!watched.has(path)) watched.set(path, await fingerprint(path));
  };
  const unchanged = async (): Promise<boolean> => {
    const entries = [...watched];
    for (let at = 0; at < entries.length; at += 64) {
      const matches = await Promise.all(entries.slice(at, at + 64).map(async ([path, value]) => await fingerprint(path) === value));
      if (matches.includes(false)) return false;
    }
    return true;
  };
  const physicalPath = async (path: string): Promise<string> => {
    const root = parse(path).root;
    const segments = path.slice(root.length).split(process.platform === "win32" ? /[\\/]/ : /\//);
    if (segments.length > 1024) throw new Error("Local Git path exceeds its inspection limit");
    let physical = root;
    for (const segment of segments) {
      if (!segment || segment === ".") continue;
      physical = segment === ".." ? dirname(physical) : await realpath(join(physical, segment));
    }
    return physical;
  };
  const checked = async (path: string, optional = false): Promise<string | null> => {
    await check(path);
    await watch(path);
    let physical: string;
    try { physical = await physicalPath(path); } catch (error) {
      if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new Error("Cannot inspect physical local Git source");
    }
    await check(physical);
    await watch(physical);
    return physical;
  };
  const text = async (path: string, optional = false): Promise<string | null> => {
    const actual = await checked(path, optional);
    if (actual === null) return null;
    const info = await stat(actual);
    if (!info.isFile() || info.size > 8192) throw new Error("Cannot inspect complete local Git selector");
    return readFile(actual, "utf8");
  };
  const requested = inspection.entryLimit ?? GIT_LOCAL_INSPECTION_ENTRIES;
  if (!Number.isFinite(requested)) throw new Error("Invalid local Git inspection limit");
  const limit = Math.max(1, Math.min(GIT_LOCAL_INSPECTION_ENTRIES, Math.floor(requested)));
  let entries = 0, incomplete = false;
  const stop = async (): Promise<void> => {
    if (!incomplete) {
      if (!inspection.approveIncomplete) throw new Error("Local Git inspection limit requires a read-scope decision");
      await inspection.approveIncomplete();
      incomplete = true;
    }
  };
  const visited = new Set<string>();
  const walkDirectory = async (path: string, depth = 0): Promise<void> => {
    if (incomplete || visited.has(path)) return;
    if (depth > 32) { await stop(); return; }
    visited.add(path);
    await check(path);
    await watch(path);
    const children = await readdir(path, { withFileTypes: true });
    for (const child of children) {
      if (++entries > limit) { await stop(); break; }
      const childPath = join(path, child.name);
      if (child.isFile()) {
        if (inspection.checkRegularFile?.(childPath) !== false) await check(childPath);
        continue;
      }
      await check(childPath);
      if (child.isDirectory()) { await walkDirectory(childPath, depth + 1); continue; }
      // Includes symlinks/reparse points and filesystems returning an unknown d_type.
      const actual = await checked(childPath);
      if (actual === null) throw new Error("Cannot inspect local Git entry");
      const info = await stat(actual);
      if (info.isDirectory()) await walkDirectory(actual, depth + 1);
      else if (!info.isFile()) throw new Error("Unsupported local Git metadata entry");
    }
  };
  const walk = async (path: string): Promise<void> => {
    const actual = await checked(path, true);
    if (actual !== null && (await stat(actual)).isDirectory()) await walkDirectory(actual);
  };
  const seenObjects = new Set<string>();
  const objects = async (path: string, depth: number, optional = false): Promise<void> => {
    if (depth > 5) throw new Error("Local Git alternate chain exceeds its five-level limit");
    if (seenObjects.size > 4096) throw new Error("Local Git alternate graph exceeds its selector limit");
    const actual = await checked(path, optional);
    if (actual === null || seenObjects.has(actual)) return;
    if (!(await stat(actual)).isDirectory()) throw new Error("Local Git alternate target must be a readable object directory");
    await access(actual, constants.R_OK | constants.X_OK);
    seenObjects.add(actual);
    // Selectors remain mandatory even when a bulk-file inspection is incomplete.
    await checked(join(actual, "info"), true);
    const alternates = await text(join(actual, "info/alternates"), true);
    if (alternates !== null) for (const target of alternates.split("\n").filter(Boolean)) {
      if (target.startsWith('"') || /\p{Cc}/u.test(target)) throw new Error("Cannot inspect quoted or control-containing local Git alternates");
      await objects(isAbsolute(target) ? target : `${actual}/${target}`, depth + 1);
    }
    const httpAlternates = await text(join(actual, "info/http-alternates"), true);
    if (httpAlternates?.trim()) throw new Error("Local Git HTTP alternates require a separately validated remote and are refused");
    await walkDirectory(actual);
  };
  const seen = new Set<string>();
  const directory = async (path: string, depth: number, sourceFile = false): Promise<void> => {
    if (depth > 8) throw new Error("Local Git selector chain exceeds its limit");
    const actual = await checked(path);
    if (actual === null || seen.has(actual)) throw new Error("Local Git selector cycle");
    seen.add(actual);
    const info = await stat(actual);
    if (info.isFile()) {
      if (sourceFile) {
        const file = await open(actual, "r");
        try {
          const prefix = Buffer.alloc(7); await file.read(prefix, 0, 7, 0);
          if (prefix.toString() !== "gitdir:") return;
        } finally { await file.close(); }
      }
      const pointer = await text(actual);
      if (pointer === null) throw new Error("Invalid local Git selector");
      const line = pointer.replace(/\r?\n$/, ""), target = line.startsWith("gitdir: ") ? line.slice(8) : "";
      if (!target || target !== target.trim() || /[\0\r\n]/.test(target)) throw new Error("Invalid or ambiguous local Git selector target");
      await directory(isAbsolute(target) ? target : `${dirname(path)}/${target}`, depth + 1);
      return;
    }
    if (!info.isDirectory()) throw new Error("Invalid local Git source type");
    const common = await text(join(actual, "commondir"), true);
    if (common !== null) {
      const target = common.replace(/\r?\n$/, "");
      if (!target || target !== target.trim() || /[\0\r\n]/.test(target)) throw new Error("Invalid or ambiguous local Git common directory");
      await directory(isAbsolute(target) ? target : `${actual}/${target}`, depth + 1);
    }
    for (const part of ["HEAD", "packed-refs"]) await checked(join(actual, part), true);
    await objects(join(actual, "objects"), 0, true);
    await walk(join(actual, "refs"));
  };
  const sourcePath = isAbsolute(url) ? url : url.startsWith("~") ? resolveUserPath(url, repoRoot) : `${repoRoot}/${url}`;
  const source = await checked(sourcePath, true);
  if (source !== null) {
    if ((await stat(source)).isDirectory()) {
      const metadataPath = `${sourcePath}/.git`;
      const metadata = await checked(metadataPath, true);
      await directory(metadata === null ? sourcePath : metadataPath, 0);
    } else await directory(sourcePath, 0, true);
  }
  if (!await unchanged()) throw new Error("Local Git source changed during inspection; retry the operation");
  inspection.cache?.set(key, { unchanged });
}
