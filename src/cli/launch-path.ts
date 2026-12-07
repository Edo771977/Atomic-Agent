import { posix, win32 } from "node:path";

/** The same fully qualified PATH rule for lookup, preview and every client child. */
export function absoluteLaunchPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string {
  const path = platform === "win32" ? win32 : posix;
  const value = env.PATH ?? env.Path ?? (platform === "win32"
    ? Object.entries(env).find(([key, entry]) => key.toUpperCase() === "PATH" && entry !== undefined)?.[1] : undefined) ?? "";
  return value.split(path.delimiter).filter(entry => path.isAbsolute(entry) &&
    (platform !== "win32" || /^[a-z]:[\\/]|^\\\\[^\\]+\\[^\\]+/i.test(entry))).join(path.delimiter);
}

/** Keep an explicit empty PATH; deleting it would enable an interpreter's defaults. */
export function launchPathEnvironment(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): NodeJS.ProcessEnv {
  const filtered = { ...env };
  if (platform === "win32") for (const key of Object.keys(filtered)) {
    if (key.toUpperCase() === "PATH") delete filtered[key];
  }
  filtered.PATH = absoluteLaunchPath(env, platform);
  return filtered;
}
