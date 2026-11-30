import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join, resolve } from "node:path";
import { readProcessTable, type ProcessIdentity } from "./tool-process-identity.js";
import { isProcessInToolJob, runWindowsProbe } from "./tool-windows-job.js";

export interface ToolRunnerRecord {
  version: 1;
  pid: number;
  startTime: string;
  executionId: string;
  stateDir: string;
  endpoint: string;
  group?: string;
  session?: string;
  job?: string;
  policyEnv?: Record<string, string>;
}
/** OS account home, not HOME/USERPROFILE/XDG or any child-supplied environment. */
export function toolRunnerDiscoveryDir(): string {
  return join(userInfo().homedir, ".atomic-agent", "tool-runners");
}
export function ownerOnlyPath(path: string, directory: boolean): boolean {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile())) return false;
    if (process.platform === "win32") {
      const encoded = Buffer.from(path, "utf8").toString("base64");
      return runWindowsProbe(`$ErrorActionPreference='Stop'
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
$a=[IO.${directory ? "Directory" : "File"}]::GetAccessControl($p)
$s=[Security.Principal.WindowsIdentity]::GetCurrent().User
$r=$a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
if($a.GetOwner([Security.Principal.SecurityIdentifier]) -ne $s -or @($r | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference -ne $s }).Count) { exit 1 }`).trim() === "";
    }
    return stat.uid === process.getuid!() && (stat.mode & 0o777) === (directory ? 0o700 : 0o600);
  } catch { return false; }
}
function restrictToolPath(path: string, directory: boolean): void {
  if (process.platform !== "win32") return;
  const encoded = Buffer.from(path, "utf8").toString("base64");
  runWindowsProbe(`$ErrorActionPreference='Stop'
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
$s=[Security.Principal.WindowsIdentity]::GetCurrent().User
$a=New-Object Security.AccessControl.${directory ? "DirectorySecurity" : "FileSecurity"}
$a.SetOwner($s); $a.SetAccessRuleProtection($true,$false)
$r=New-Object Security.AccessControl.FileSystemAccessRule($s,'FullControl',${directory ? "'ContainerInherit,ObjectInherit','None'," : ""}'Allow')
$a.AddAccessRule($r); [IO.${directory ? "Directory" : "File"}]::SetAccessControl($p,$a)`);
}
export function ensureToolRunnerDir(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (process.platform === "win32" && !ownerOnlyPath(path, true)) restrictToolPath(path, true);
  if (!ownerOnlyPath(path, true)) throw new Error("Tool runner directory must be owner-only (0700)");
}
export function writeToolRunnerRecord(dir: string, record: ToolRunnerRecord): string {
  ensureToolRunnerDir(dir);
  const path = join(dir, `${record.executionId}.json`);
  writeFileSync(path, JSON.stringify(record), { flag: "wx", mode: 0o600 });
  restrictToolPath(path, false);
  if (!ownerOnlyPath(path, false)) throw new Error("Tool runner record must be owner-only (0600)");
  return path;
}
function readRecord(path: string): ToolRunnerRecord | undefined {
  if (!ownerOnlyPath(path, false)) return undefined;
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fstatSync(fd);
    if (stat.size > 8192 || !stat.isFile() || (process.platform !== "win32" && (stat.uid !== process.getuid!() || (stat.mode & 0o777) !== 0o600))) return undefined;
    const r = JSON.parse(readFileSync(fd, "utf8")) as ToolRunnerRecord;
    if (r.version !== 1 || !Number.isSafeInteger(r.pid) || r.pid <= 0 || typeof r.startTime !== "string" || !r.startTime ||
        !/^[a-f0-9]{32}$/.test(r.executionId) || typeof r.stateDir !== "string" || resolve(r.stateDir) !== r.stateDir ||
        typeof r.endpoint !== "string" || r.endpoint.length > 1024) return undefined;
    return r;
  } finally { closeSync(fd); }
}
export function findToolRunner(options: {
  registryDirs?: readonly string[];
  table?: ReadonlyMap<number, ProcessIdentity>;
  pid?: number;
  platform?: NodeJS.Platform;
  isInJob?: (pid: number, job: string) => boolean;
} = {}): ToolRunnerRecord | undefined {
  const dirs = (options.registryDirs ?? [toolRunnerDiscoveryDir()]).filter(dir => {
    try { return readdirSync(dir).some(name => /^[a-f0-9]{32}\.json$/.test(name)); } catch { return false; }
  });
  if (!dirs.length) return undefined;
  const pid = options.pid ?? process.pid;
  const platform = options.platform ?? process.platform;
  const table = options.table ?? readProcessTable();
  const own = table.get(pid);
  const ancestors = new Set<number>();
  let current = own;
  for (let depth = 0; current && depth < 128 && !ancestors.has(current.pid); depth++) {
    ancestors.add(current.pid); current = table.get(current.ppid);
  }
  if (current) return undefined;
  for (const dir of dirs) {
    if (!ownerOnlyPath(dir, true)) continue;
    for (const name of readdirSync(dir).filter(name => /^[a-f0-9]{32}\.json$/.test(name)).slice(0, 4096)) {
      try {
        const record = readRecord(join(dir, name));
        if (!record || table.get(record.pid)?.startTime !== record.startTime) continue;
        if (platform === "win32" && record.job) {
          if ((options.isInJob ?? isProcessInToolJob)(pid, record.job)) return record;
          continue;
        }
        if (ancestors.has(record.pid)) return record;
        // Runner has its own session/group. Never match the agent's terminal group.
        if (record.group === String(record.pid) && own?.group === record.group ||
            record.session === String(record.pid) && own?.session === record.session) return record;
      } catch { /* stale, replaced, inaccessible, malformed: never authority */ }
    }
  }
  return undefined;
}
