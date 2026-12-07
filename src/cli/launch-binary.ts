import { findOnPath } from "./cloudflared.js";
import { absoluteLaunchPath } from "./launch-path.js";

/** Trust absolute PATH entries and preserve their executable/shim spelling. */
export function findLaunchBinary(binary: string, env: NodeJS.ProcessEnv): string | null {
  return findOnPath(binary, { ...env, PATH: absoluteLaunchPath(env) });
}
