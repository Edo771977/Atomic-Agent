import { execFile, execFileSync } from "node:child_process";
import { readlinkSync } from "node:fs";
import { basename } from "node:path";
import { processStartedAtMs } from "./core-operation.js";

export interface CoreProcessIdentity {
  pidStartTimeMs?: number;
  pidExecutable?: string;
}

/** Read only; a missing permission, tool or process leaves identity unknown. */
export async function readCoreProcessIdentity(pid: number, platform = process.platform): Promise<CoreProcessIdentity> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return {};
  if (platform === "win32") {
    try {
      const raw = await new Promise<string>((resolve, reject) => {
        const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
          `Get-Process -Id ${pid} -ErrorAction Stop | ForEach-Object { $start = $null; try { $start = ([DateTimeOffset]$_.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds() } catch {}; [pscustomobject]@{ start = $start; executable = $_.ProcessName } } | ConvertTo-Json -Compress`,
        ], { encoding: "utf8", timeout: 2000, maxBuffer: 4096, windowsHide: true }, (error, stdout) => {
          if (error) reject(error); else resolve(stdout);
        });
        // PowerShell 5.1 can wait for EOF even with -NonInteractive.
        child.stdin?.end();
      });
      const row = JSON.parse(raw) as { start?: unknown; executable?: unknown };
      return {
        ...(typeof row.start === "number" && Number.isFinite(row.start) && row.start > 0 ? { pidStartTimeMs: row.start } : {}),
        ...(typeof row.executable === "string" && row.executable.trim() ? { pidExecutable: row.executable.trim().toLowerCase() } : {}),
      };
    } catch { return {}; }
  }
  const identity: CoreProcessIdentity = {};
  const started = processStartedAtMs(pid, platform);
  if (started !== null && Number.isFinite(started) && started > 0) identity.pidStartTimeMs = started;
  try {
    const executable = platform === "linux" ? readlinkSync(`/proc/${pid}/exe`)
      : platform === "darwin" ? execFileSync("/bin/ps", ["-o", "comm=", "-p", String(pid)],
        { encoding: "utf8", timeout: 2000, maxBuffer: 4096, stdio: ["ignore", "pipe", "ignore"] }).trim() : "";
    if (executable) identity.pidExecutable = basename(executable.replace(/ \(deleted\)$/, ""));
  } catch { /* identity may still have a readable start time */ }
  return identity;
}

/** Capture while Core still owns the session, never after its unload. */
export async function withCoreProcessIdentity<T extends { pid: number } & CoreProcessIdentity>(record: T): Promise<T & CoreProcessIdentity> {
  if (record.pidStartTimeMs !== undefined || record.pidExecutable !== undefined) return record;
  return { ...record, ...await readCoreProcessIdentity(record.pid) };
}

export async function coreProcessIdentityState(record: { pid: number } & CoreProcessIdentity): Promise<"same" | "different" | "unknown"> {
  if (record.pidStartTimeMs === undefined && record.pidExecutable === undefined) return "unknown";
  const current = await readCoreProcessIdentity(record.pid);
  // Linux derives wall time from uptime, which can vary by one clock tick.
  const slack = process.platform === "linux" ? 10 : 0;
  const hasStart = typeof record.pidStartTimeMs === "number" && Number.isFinite(record.pidStartTimeMs) && current.pidStartTimeMs !== undefined;
  if ((typeof record.pidStartTimeMs === "number" && Number.isFinite(record.pidStartTimeMs) &&
    current.pidStartTimeMs !== undefined && Math.abs(record.pidStartTimeMs - current.pidStartTimeMs) > slack) ||
    (typeof record.pidExecutable === "string" && current.pidExecutable !== undefined && record.pidExecutable !== current.pidExecutable)) return "different";
  return hasStart ? "same" : "unknown";
}
