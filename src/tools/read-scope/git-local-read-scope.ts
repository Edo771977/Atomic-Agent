import { open, opendir, readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, parse } from "node:path";
import { resolveUserPath } from "../os/expand-home.js";

export const GIT_LOCAL_INSPECTION_ENTRIES = 4096;
export interface GitLocalInspection {
  /** Lower bounded test/embedding budget; never increases the production ceiling. */
  entryLimit?: number;
  approveMore?: () => Promise<void>;
}

/** Check physical sources before reading their repository selectors, then each selector's target. */
export async function checkLocalGitSource(
  url: string,
  repoRoot: string,
  check: (path: string) => Promise<void>,
  inspection: GitLocalInspection = {},
): Promise<void> {
  const drive = process.platform === "win32" && /^[A-Za-z]:[\\/]/.test(url);
  if (process.platform === "win32" && /^[A-Za-z]:(?![\\/])/.test(url)) throw new Error("Drive-relative local Git sources are refused");
  if (!drive && (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || !isAbsolute(url) && /^[^/\\]+:/.test(url))) return;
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
  const requestedLimit = inspection.entryLimit ?? GIT_LOCAL_INSPECTION_ENTRIES;
  if (!Number.isFinite(requestedLimit)) throw new Error("Invalid local Git inspection limit");
  const limit = Math.max(1, Math.min(GIT_LOCAL_INSPECTION_ENTRIES, Math.floor(requestedLimit)));
  let entries = 0, extended = false;
  const checked = async (path: string, optional = false): Promise<string | null> => {
    if (++entries > limit && !extended) {
      if (inspection.approveMore === undefined) throw new Error("Local Git inspection limit requires approval");
      await inspection.approveMore(); extended = true;
    }
    if (entries > limit * 4) throw new Error("Local Git inspection limit exceeded");
    await check(path);
    let physical: string;
    try { physical = await physicalPath(path); } catch (error) {
      if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new Error("Cannot inspect physical local Git source");
    }
    await check(physical);
    return physical;
  };
  const text = async (path: string, optional = false): Promise<string | null> => {
    const actual = await checked(path, optional);
    if (actual === null) return null;
    const info = await stat(actual);
    if (!info.isFile() || info.size > 8192) throw new Error("Cannot inspect complete local Git selector");
    return readFile(actual, "utf8");
  };
  const visitedFiles = new Set<string>();
  const walk = async (path: string, depth = 0): Promise<void> => {
    if (depth > 32) throw new Error("Local Git inspection limit exceeded");
    const actual = await checked(path, true);
    if (actual === null || visitedFiles.has(actual)) return;
    visitedFiles.add(actual);
    if ((await stat(actual)).isDirectory()) {
      const dir = await opendir(actual);
      for await (const entry of dir) await walk(join(actual, entry.name), depth + 1);
    }
  };
  const seenObjects = new Set<string>();
  const objects = async (path: string, depth: number, optional = false): Promise<void> => {
    if (depth > 5) throw new Error("Local Git alternate chain exceeds its five-level limit");
    const actual = await checked(path, optional);
    if (actual === null || seenObjects.has(actual)) return;
    if (!(await stat(actual)).isDirectory()) throw new Error("Local Git alternate target must be a readable object directory");
    seenObjects.add(actual);
    await walk(actual);
    const alternates = await text(join(actual, "info/alternates"), true);
    if (alternates !== null) for (const target of alternates.split("\n").filter(Boolean)) {
      if (target.startsWith('"') || /\p{Cc}/u.test(target)) throw new Error("Cannot inspect quoted or control-containing local Git alternates");
      await objects(isAbsolute(target) ? target : `${actual}/${target}`, depth + 1);
    }
    const httpAlternates = await text(join(actual, "info/http-alternates"), true);
    if (httpAlternates?.trim()) throw new Error("Local Git HTTP alternates require a separately validated remote and are refused");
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
          if (prefix.toString() !== "gitdir:") return; // a scoped bundle/file, not a gitfile
        } finally { await file.close(); }
      }
      const pointer = await text(actual);
      if (pointer === null || !pointer.startsWith("gitdir:")) throw new Error("Invalid local Git selector");
      const line = pointer.replace(/\r?\n$/, "");
      const target = line.startsWith("gitdir: ") ? line.slice(8) : "";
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
    for (const part of ["HEAD", "packed-refs", "refs"]) await walk(join(actual, part));
    await objects(join(actual, "objects"), 0, true);
  };
  // Do not collapse '..' before the filesystem has followed preceding links.
  const sourcePath = isAbsolute(url) ? url : url.startsWith("~") ? resolveUserPath(url, repoRoot) : `${repoRoot}/${url}`;
  const source = await checked(sourcePath, true);
  if (source === null) return; // Git retains its ordinary missing-path error.
  if ((await stat(source)).isDirectory()) {
    const metadataPath = `${sourcePath}/.git`;
    const metadata = await checked(metadataPath, true);
    await directory(metadata === null ? sourcePath : metadataPath, 0);
  } else await directory(sourcePath, 0, true);
}
