import { open, readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, parse } from "node:path";
import { resolveUserPath } from "../os/expand-home.js";

/** Check physical sources before reading their repository selectors, then each selector's target. */
export async function checkLocalGitSource(
  url: string,
  repoRoot: string,
  check: (path: string) => Promise<void>,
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
  const checked = async (path: string, optional = false): Promise<string | null> => {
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
      const target = pointer.slice(7).trim();
      if (!target || /[\0\r\n]/.test(target)) throw new Error("Invalid local Git selector target");
      await directory(isAbsolute(target) ? target : `${dirname(path)}/${target}`, depth + 1);
      return;
    }
    if (!info.isDirectory()) throw new Error("Invalid local Git source type");
    const common = await text(join(actual, "commondir"), true);
    if (common !== null) {
      const target = common.trim();
      if (!target || /[\0\r\n]/.test(target)) throw new Error("Invalid local Git common directory");
      await directory(isAbsolute(target) ? target : `${actual}/${target}`, depth + 1);
    }
    for (const part of ["objects", "objects/pack"]) await checked(join(actual, part), true);
    const alternates = await text(join(actual, "objects/info/alternates"), true);
    if (alternates !== null) {
      for (const target of alternates.split(/\r?\n/).filter(Boolean)) {
        if (target.startsWith('"') || target.includes("\0")) throw new Error("Cannot inspect quoted local Git alternates");
        await checked(isAbsolute(target) ? target : `${actual}/objects/${target}`);
      }
    }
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
