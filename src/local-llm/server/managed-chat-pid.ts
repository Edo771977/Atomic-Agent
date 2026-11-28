import { readFileSync } from "node:fs";
import { coreSessionPath } from "../core/core-state.js";
import { resolvePidFilePath } from "../backend-paths.js";

/** Shared read-only source for the client and daemon diagnostics. */
export function readManagedChatPid(dataDir: string): { pid: number | null; path: string | null } {
  const path = coreSessionPath(dataDir, "chat");
  try {
    const record = JSON.parse(readFileSync(path, "utf8")) as { pid?: unknown; awaitingExit?: unknown };
    if (record.awaitingExit === true) return { pid: null, path: null };
    if (Number.isInteger(record.pid) && (record.pid as number) > 0) return { pid: record.pid as number, path };
  } catch { /* no usable Core record: use the legacy pid file */ }
  const mirror = resolvePidFilePath(dataDir);
  const pid = Number(readFileSync(mirror, "utf8").trim());
  return { pid: Number.isInteger(pid) && pid > 0 ? pid : null, path: mirror };
}
