import { constants } from "node:fs";
import { access, lstat, open, readFile, readdir, readlink, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, parse } from "node:path";
import { homedir } from "node:os";

export const GIT_LOCAL_INSPECTION_ENTRIES = 200_000;
export interface GitLocalInspection {
  entryLimit?: number;
  approveIncomplete?: () => Promise<void>;
  mode?: "clone" | "transfer";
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
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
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
  if (inspection.mode === "clone" && url.startsWith("~")) throw new Error("os.git.clone: `url` home sources require an explicit absolute path");
  const home = url.startsWith("~") ? process.env.HOME ?? (process.platform === "win32" ? homedir() : "") : "";
  const key = `${inspection.mode ?? "transfer"}\0${repoRoot}\0${url}\0${home}`;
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
  let unresolvedLink = false;
  const checked = async (path: string, optional = false): Promise<string | null> => {
    await check(path);
    await watch(path);
    let physical: string;
    try { physical = await physicalPath(path); } catch (error) {
      if (optional && ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        // A dangling link can acquire a target without changing its own lstat fingerprint.
        if (watched.get(path) !== null) unresolvedLink = true;
        return null;
      }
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
    if (depth > 6) throw new Error("Local Git alternate chain exceeds Git's six-edge limit");
    if (seenObjects.size > 4096) throw new Error("Local Git alternate graph exceeds its selector limit");
    const actual = await checked(path, optional);
    if (actual === null || seenObjects.has(actual)) return;
    if (!(await stat(actual)).isDirectory()) throw new Error("Local Git alternate target must be a readable object directory");
    await access(actual, constants.R_OK | constants.X_OK);
    seenObjects.add(actual);
    // Selectors remain mandatory even when a bulk-file inspection is incomplete.
    await checked(join(actual, "info"), true);
    const alternates = await text(join(actual, "info/alternates"), true);
    // Git opens this selector at depth six but ignores its outgoing records.
    // At shallower levels only a hash in column zero starts a comment.
    if (depth < 6 && alternates !== null) for (const target of alternates.split("\n").filter(line => line && !line.startsWith("#"))) {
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
  if (url.startsWith("~") && url !== "~" && !url.startsWith("~/") && !(process.platform === "win32" && url.startsWith("~\\"))) throw new Error("Named-user local Git homes require an explicit absolute path");
  if (url.startsWith("~") && (!isAbsolute(home) || process.platform === "win32" && !/^(?:[A-Za-z]:[\\/]|[\\/]{2})/.test(home))) throw new Error("Local Git home must be an absolute native path");
  // Expanding ~ must leave link/.. components for filesystem resolution too.
  let sourcePath = isAbsolute(url) ? url : url === "~" ? home : url.startsWith("~") ? `${home}/${url.slice(2)}` : `${repoRoot}/${url}`;
  while (sourcePath.length > parse(sourcePath).root.length && sourcePath.endsWith("/")) sourcePath = sourcePath.slice(0, -1);
  const isGitDirectory = async (path: string): Promise<boolean> => {
    const headPath = `${path}/HEAD`;
    await checked(headPath, true);
    let symbolicHead: string | undefined;
    try {
      if ((await lstat(headPath)).isSymbolicLink()) {
        const target = await readlink(headPath);
        if (target.startsWith("refs/")) {
          if (/\p{Cc}/u.test(target)) throw new Error("Control-containing symbolic Git HEAD targets are refused");
          // Git recognizes this signature even when its branch does not exist.
          // Do not mistake a dangling symbolic HEAD for an absent repository.
          await checked(`${path}/${target}`, true);
          symbolicHead = `ref: ${target}`;
        }
      }
    } catch (error) {
      if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
    const head = symbolicHead ?? await text(headPath, true);
    if (head === null || !/^(?:ref:[ \t\r\n\v\f]*refs\/|[a-f0-9]{40})/i.test(head)) return false;
    let commonPath = path;
    const common = await text(`${path}/commondir`, true);
    if (common !== null) {
      const target = common.replace(/\r?\n$/, "");
      if (!target || target !== target.trim() || /[\0\r\n]/.test(target)) throw new Error("Invalid or ambiguous local Git common directory");
      commonPath = isAbsolute(target) ? target : `${path}/${target}`;
    }
    for (const part of ["objects", "refs"]) {
      const actual = await checked(`${commonPath}/${part}`, true);
      if (actual === null) return false;
      if (!(await stat(actual)).isDirectory()) throw new Error("Invalid local Git repository signature");
      await access(actual, constants.X_OK);
    }
    return true;
  };
  let selected = false;
  // Same precedence as enter_repo/get_repo_path_1; never normalize link/.. early.
  for (const suffix of ["/.git", "", ".git/.git", ".git"]) {
    const candidate = sourcePath + suffix, actual = await checked(candidate, true);
    if (actual === null) continue;
    const info = await stat(actual);
    if (info.isDirectory()) {
      if (!await isGitDirectory(actual)) continue;
      await directory(candidate, 0); selected = true; break;
    }
    if (info.isFile()) {
      if (inspection.mode === "clone") {
        const file = await open(actual, "r");
        try {
          const prefix = Buffer.alloc(8); await file.read(prefix, 0, 8, 0);
          if (prefix.toString() !== "gitdir: ") continue;
        } finally { await file.close(); }
      }
      await directory(candidate, 0, true); selected = true; break;
    }
  }
  if (!selected && inspection.mode === "clone") for (const suffix of [".bundle", ""]) {
    const candidate = sourcePath + suffix, actual = await checked(candidate, true);
    if (actual !== null && (await stat(actual)).isFile()) { await directory(candidate, 0, true); break; }
  }
  if (!await unchanged()) throw new Error("Local Git source changed during inspection; retry the operation");
  if (selected && !unresolvedLink) inspection.cache?.set(key, { unchanged });
}
