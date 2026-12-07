import { realpathSync } from "node:fs";
import { posix, win32 } from "node:path";
import { findOnPath } from "./cloudflared.js";

/** Operator-selected, fully qualified directories; drive-relative paths are excluded. */
export function absoluteLaunchPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string {
  const path = platform === "win32" ? win32 : posix;
  return (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(entry =>
    path.isAbsolute(entry) && (platform !== "win32" || /^[a-z]:[\\/]|^\\\\[^\\]+\\[^\\]+/i.test(entry))).join(path.delimiter);
}

/** Trust absolute PATH entries without cwd, ownership, mode or ACL probes. */
export function findLaunchBinary(binary: string, env: NodeJS.ProcessEnv): string | null {
  const candidate = findOnPath(binary, { ...env, PATH: absoluteLaunchPath(env) });
  if (!candidate) return null;
  try { return realpathSync(candidate); } catch { return null; }
}
