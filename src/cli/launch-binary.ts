import { realpathSync } from "node:fs";
import { findOnPath } from "./cloudflared.js";
import { absoluteLaunchPath } from "./launch-path.js";

/** Trust absolute PATH entries without cwd, ownership, mode or ACL probes. */
export function findLaunchBinary(binary: string, env: NodeJS.ProcessEnv): string | null {
  const candidate = findOnPath(binary, { ...env, PATH: absoluteLaunchPath(env) });
  if (!candidate) return null;
  try { return realpathSync(candidate); } catch { return null; }
}
