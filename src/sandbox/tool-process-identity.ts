import { windowsProcessTable } from "../native/windows-process.js";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { runWindowsProbe } from "./tool-windows-job.js";
import { WINDOWS_JSON_API } from "./tool-windows-json.js";

export interface ProcessIdentity {
  pid: number;
  ppid: number;
  startTime: string;
  group?: string;
  session?: string;
}
/** Same Win32_Process/DMTF identity as CIM, without PowerShell cmdlet autoload. */
export const WINDOWS_PROCESS_API = String.raw`
[void][Reflection.Assembly]::Load('System.Management, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
function Convert-AtomicDmtfStartTime([string]$text) {
  if($text -cnotmatch '^[0-9]{14}\.[0-9]{6}[+-][0-9]{3}$') { throw 'Process creation identity is indeterminate' }
  $date=[DateTime]::ParseExact($text.Substring(0,21),'yyyyMMddHHmmss.ffffff',[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::None)
  $minutes=[int]$text.Substring(22,3)
  if($text.Substring(21,1) -eq '-') { $minutes=-$minutes }
  $instant=[DateTimeOffset]::new([DateTime]::SpecifyKind($date,[DateTimeKind]::Unspecified),[TimeSpan]::FromMinutes($minutes))
  return $instant.UtcDateTime.ToFileTimeUtc().ToString()
}
function Get-AtomicProcessTable {
  $searcher=[System.Management.ManagementObjectSearcher]::new('\\.\root\cimv2','SELECT ProcessId,ParentProcessId,CreationDate FROM Win32_Process')
  try {
    $instances=$searcher.Get()
    try {
      $rows=[System.Collections.Generic.List[object]]::new()
      foreach($instance in $instances) {
        try {
          if($instance['CreationDate']) {
            $created=Convert-AtomicDmtfStartTime ([string]$instance['CreationDate'])
            $rows.Add(@{pid=[int]$instance['ProcessId'];ppid=[int]$instance['ParentProcessId'];startTime=$created})
          }
        } finally { $instance.Dispose() }
      }
    } finally { $instances.Dispose() }
    if(!$rows.Count) { throw 'Process identity snapshot is unavailable' }
    return $rows.ToArray()
  } finally { $searcher.Dispose() }
}
`;
export function parseLinuxProcessStat(pid: number, stat: string, boot: string): ProcessIdentity {
  const fields = stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/);
  if (fields.length < 20 || fields[0] === "Z" || fields[0] === "X") throw new Error("Process is not live");
  return { pid, ppid: Number(fields[1]), group: fields[2], session: fields[3], startTime: `${boot}:${fields[19]}` };
}
export function parseMacProcessTable(rows: string, observerPid: number): Map<number, ProcessIdentity> {
  const result = new Map<number, ProcessIdentity>();
  for (const line of rows.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (match && Number(match[1]) !== observerPid && !/^[ZX]/.test(match[5]!)) result.set(Number(match[1]), { pid: Number(match[1]), ppid: Number(match[2]), group: match[3], session: match[4], startTime: match[6]! });
  }
  return result;
}
export function readProcessTable(options: { /** Host-only synthetic snapshot seam. */ linuxEntries?: readonly string[] } = {}): Map<number, ProcessIdentity> {
  const result = new Map<number, ProcessIdentity>();
  if (process.platform === "linux") {
    const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    const names = (options.linuxEntries ?? readdirSync("/proc")).filter(name => /^\d+$/.test(name));
    if (names.length > 65536) throw new Error("Process identity is indeterminate: Linux snapshot exceeds the enumeration limit");
    for (const name of names) {
      try { const p = parseLinuxProcessStat(Number(name), readFileSync(`/proc/${name}/stat`, "utf8"), boot); result.set(p.pid, p); }
      catch { /* exited, zombie, or inaccessible */ }
    }
  } else if (process.platform === "darwin") {
    const probe = spawnSync("/bin/ps", ["-axo", "pid=,ppid=,pgid=,sess=,stat=,lstart="], { encoding: "utf8", env: { LC_ALL: "C", PATH: "/usr/bin:/bin" }, timeout: 5000 });
    if (probe.error || probe.status !== 0) throw probe.error ?? new Error("Process identity probe failed");
    return parseMacProcessTable(probe.stdout, probe.pid);
  } else if (process.platform === "win32") {
    const native = windowsProcessTable();
    if (native) return native;
    const data: unknown = JSON.parse(runWindowsProbe(`$ErrorActionPreference='Stop'
${WINDOWS_JSON_API}
${WINDOWS_PROCESS_API}
$atomicJson.Serialize(@(Get-AtomicProcessTable))`));
    for (const p of (Array.isArray(data) ? data : [data]) as ProcessIdentity[]) if (Number.isSafeInteger(p.pid)) result.set(p.pid, p);
  } else throw new Error("Tool process identity is unavailable on this platform");
  return result;
}
