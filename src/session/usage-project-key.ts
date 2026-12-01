import { createHash } from "node:crypto";
import { resolve } from "node:path";

import { USAGE_NO_PROJECT_KEY, type UsageProjectRef } from "./usage-history-types.js";

/**
 * How `usage-history.json` names a project and a session (ATO-2442)
 * without storing a path, folder name or session id. Full SHA-256
 * keys identify aggregates; project labels show only a hash prefix.
 * These hashes are data, not authorization or an anonymity guarantee.
 *
 * The path is resolved first and, on Windows, compared without case,
 * so `C:\Code\App` and `c:\code\app\` are one project.
 */
export function usageProjectRef(workingDir: string | null | undefined): UsageProjectRef {
  if (typeof workingDir !== "string" || workingDir.trim() === "" || Buffer.byteLength(workingDir) > 4096) return noProject();
  const full = resolve(workingDir);
  const canonical = process.platform === "win32" ? full.toLowerCase() : full;
  const key = shortHash(canonical);
  return { key, label: `project-${key.slice(0, 12)}` };
}

export function usageSessionKey(sessionId: string): string {
  return shortHash(`session:${sessionId}`);
}

export function noProject(): UsageProjectRef {
  return { key: USAGE_NO_PROJECT_KEY, label: "(no project)" };
}

function shortHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
