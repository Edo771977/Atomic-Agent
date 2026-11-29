import { lstatSync, realpathSync } from "node:fs";
import { resolveUserPath } from "../os/expand-home.js";
import { canonical } from "../read-scope/scratch-paths.js";

export interface VisionReadFile {
  readonly path: string;
  readonly dev: bigint;
  readonly ino: bigint;
}

/** Pin image arguments to their real targets before taint, scope and loading. */
export function resolveVisionReadPaths(args: Record<string, unknown>, workingDir: string): {
  args: Record<string, unknown>; files: ReadonlyMap<string, VisionReadFile | null>;
} {
  const files = new Map<string, VisionReadFile | null>();
  const target = (value: unknown): unknown => {
    if (typeof value !== "string" || value.length === 0) return value;
    const path = canonical(resolveUserPath(value, workingDir));
    // A fresh dispatch owns these stamps; neither model arguments nor a
    // saved context can supply admission for a replacement file.
    try {
      const info = lstatSync(path, { bigint: true });
      files.set(path, realpathSync.native(path) === path ? { path, dev: info.dev, ino: info.ino } : null);
    } catch { files.set(path, null); }
    return path;
  };
  return { args: { ...args,
    ...(typeof args.path === "string" ? { path: target(args.path) } : {}),
    ...(Array.isArray(args.paths) ? { paths: args.paths.map(target) } : {}),
  }, files };
}
