import { windowsCore, windowsProcess } from "../../native/windows-process.js";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, readlinkSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { processStartedAtMs } from "./core-operation.js";

export interface CoreProcessIdentity {
  pidStartTimeMs?: number;
  pidExecutable?: string;
  /** Linux boot UUID plus kernel start ticks: unaffected by wall clock corrections. */
  pidStartId?: string;
}

/** Read only; a missing permission, tool or process leaves identity unknown. */
export async function readCoreProcessIdentity(pid: number, platform = process.platform): Promise<CoreProcessIdentity> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return {};
  if (platform === "win32") {
    const native = windowsCore(pid);
    if (native !== undefined) return native ?? {};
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
  return readCoreProcessIdentitySync(pid, platform);
}

/** Registration-only compatibility reader; model loads and request probes use the async readers. */
export function readCoreProcessIdentitySync(pid: number, platform = process.platform): CoreProcessIdentity {
  if (!Number.isSafeInteger(pid) || pid <= 0) return {};
  if (platform === "win32") {
    const native = windowsCore(pid);
    if (native !== undefined) return native ?? {};
    try {
      const raw = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `Get-Process -Id ${pid} -ErrorAction Stop | ForEach-Object { $start = $null; try { $start = ([DateTimeOffset]$_.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds() } catch {}; [pscustomobject]@{ start = $start; executable = $_.ProcessName } } | ConvertTo-Json -Compress`,
      ], { encoding: "utf8", timeout: 2000, maxBuffer: 4096, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
      const row = JSON.parse(raw) as { start?: unknown; executable?: unknown };
      return {
        ...(typeof row.start === "number" && Number.isFinite(row.start) && row.start > 0 ? { pidStartTimeMs: row.start } : {}),
        ...(typeof row.executable === "string" && row.executable.trim() ? { pidExecutable: row.executable.trim().toLowerCase() } : {}),
      };
    } catch { return {}; }
  }
  const identity: CoreProcessIdentity = {};
  if (platform === "linux") {
    try {
      identity.pidStartId = linuxStartId(readFileSync(`/proc/${pid}/stat`, "utf8"), readFileSync("/proc/sys/kernel/random/boot_id", "utf8"));
    } catch { /* start time may still be readable */ }
  }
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


function linuxStartId(stat: string, boot: string): string | undefined {
  const ticks = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
  return ticks && /^\d+$/.test(ticks) && boot.trim() ? `${boot.trim()}:${ticks}` : undefined;
}

/** Request-path probes must never launch a synchronous OS command. */
export async function readCoreProcessIdentityAsync(pid: number, platform = process.platform): Promise<CoreProcessIdentity> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return {};
  try {
    if (platform === "linux") {
      const [stat, boot, system] = await Promise.all([readFile(`/proc/${pid}/stat`, "utf8"),
        readFile("/proc/sys/kernel/random/boot_id", "utf8"), readFile("/proc/stat", "utf8")]);
      const ticks = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]);
      const bootSeconds = Number(/^btime (\d+)$/m.exec(system)?.[1]);
      return { pidStartId: linuxStartId(stat, boot),
        ...(Number.isFinite(ticks) && bootSeconds > 0 ? { pidStartTimeMs: bootSeconds * 1000 + ticks * 10 } : {}) };
    }
    if (platform === "win32") {
      const row = windowsProcess(pid, 2000);
      if (row !== undefined) return row ? { pidStartTimeMs: row.pidStartTimeMs } : {};
    }
    const raw = await new Promise<string>((resolve, reject) => {
      const windows = platform === "win32";
      if (!windows && platform !== "darwin") { resolve(""); return; }
      const child = execFile(windows ? "powershell.exe" : "/bin/ps", windows ? ["-NoProfile", "-NonInteractive", "-Command",
        `Get-Process -Id ${pid} -ErrorAction Stop | ForEach-Object { [pscustomobject]@{ start = ([DateTimeOffset]$_.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds(); executable = $_.ProcessName } } | ConvertTo-Json -Compress`,
      ] : ["-o", "lstart=", "-p", String(pid)],
      { encoding: "utf8", timeout: 2000, maxBuffer: 4096, windowsHide: true },
      (error, stdout) => error ? reject(error) : resolve(stdout));
      child.stdin?.end();
    });
    if (platform === "win32") {
      const row = JSON.parse(raw) as { start?: unknown };
      return typeof row.start === "number" && Number.isFinite(row.start) && row.start > 0 ? { pidStartTimeMs: row.start } : {};
    }
    const start = Date.parse(raw.trim());
    return Number.isFinite(start) && start > 0 ? { pidStartTimeMs: start } : {};
  } catch { return {}; }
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
