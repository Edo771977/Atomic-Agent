import { resolveUserPath } from "../os/expand-home.js";
import { canonical } from "../read-scope/scratch-paths.js";

/** Pin image arguments to their real targets before taint, scope and loading. */
export function resolveVisionReadPaths(args: Record<string, unknown>, workingDir: string): Record<string, unknown> {
  const target = (value: unknown): unknown => typeof value === "string" && value.length > 0
    ? canonical(resolveUserPath(value, workingDir)) : value;
  return { ...args,
    ...(typeof args.path === "string" ? { path: target(args.path) } : {}),
    ...(Array.isArray(args.paths) ? { paths: args.paths.map(target) } : {}),
  };
}
