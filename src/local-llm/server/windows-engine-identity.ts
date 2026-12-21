import { windowsProcess } from "../../native/windows-process.js";
import { execFile } from "node:child_process";
import { win32 } from "node:path";
import type { CoreProcessIdentity } from "../core/core-process-identity.js";

/** One process handle, or one CIM snapshot on runtimes without FFI. */
export async function readWindowsEngineIdentity(pid: number, timeoutMs = 3000): Promise<CoreProcessIdentity> {
  if (!Number.isSafeInteger(pid) || pid <= 0 || timeoutMs <= 0) return {};
  const native = windowsProcess(pid, timeoutMs);
  if (native !== undefined) return native ?? {};
  try {
    const raw = await new Promise<string>((resolve, reject) => {
      const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" -ErrorAction Stop; if ($null -eq $p) { exit 1 }; [pscustomobject]@{ pid = $p.ProcessId; start = ([DateTimeOffset]$p.CreationDate.ToUniversalTime()).ToUnixTimeMilliseconds(); executable = $p.ExecutablePath } | ConvertTo-Json -Compress`,
      ], { encoding: "utf8", timeout: timeoutMs, maxBuffer: 8192, windowsHide: true },
      (error, stdout) => error ? reject(error) : resolve(stdout));
      child.stdin?.end();
    });
    const row = JSON.parse(raw) as { pid?: unknown; start?: unknown; executable?: unknown };
    if (row.pid !== pid || typeof row.start !== "number" || !Number.isFinite(row.start) || row.start <= 0) return {};
    return { pidStartTimeMs: row.start,
      ...(typeof row.executable === "string" && win32.isAbsolute(row.executable) ? { pidExecutable: row.executable } : {}) };
  } catch { return {}; }
}
