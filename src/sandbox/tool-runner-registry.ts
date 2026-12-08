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
      const result = runWindowsProbe(`$ErrorActionPreference='Stop'
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
$a=[IO.${directory ? "Directory" : "File"}]::GetAccessControl($p)
$s=[Security.Principal.WindowsIdentity]::GetCurrent().User
$r=$a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
if($a.GetOwner([Security.Principal.SecurityIdentifier]) -ne $s -or @($r | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference -ne $s }).Count) { 'False' } else { 'True' }`).trim();
      if (result !== "True" && result !== "False") throw new Error("Tool runner permissions are indeterminate");
      return result === "True";
    }
    return stat.uid === process.getuid!() && (stat.mode & 0o777) === (directory ? 0o700 : 0o600);
  } catch (error) {
    if (process.platform === "win32" && (error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Tool runner permissions are indeterminate", { cause: error });
    return false;
  }
}
function restrictToolPath(path: string, directory: boolean): void {
  if (process.platform !== "win32") return;
  const encoded = Buffer.from(path, "utf8").toString("base64");
  runWindowsProbe(`$ErrorActionPreference='Stop'
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))
$s=[Security.Principal.WindowsIdentity]::GetCurrent().User
$a=[System.Security.AccessControl.${directory ? "DirectorySecurity" : "FileSecurity"}]::new()
$a.SetOwner($s); $a.SetAccessRuleProtection($true,$false)
$r=[System.Security.AccessControl.FileSystemAccessRule]::new($s,'FullControl',${directory ? "'ContainerInherit,ObjectInherit','None'," : ""}'Allow')
$a.AddAccessRule($r); [IO.${directory ? "Directory" : "File"}]::SetAccessControl($p,$a)`);
}
export function ensureToolRunnerDir(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (process.platform === "win32" && !ownerOnlyPath(path, true)) restrictToolPath(path, true);
  if (!ownerOnlyPath(path, true)) throw new Error("Tool runner directory must be owner-only (0700)");
}
export function writeToolRunnerRecord(dir: string, record: ToolRunnerRecord): string {
  const serialized = JSON.stringify(record);
  if (Buffer.byteLength(serialized) > 65536) throw new Error("Tool runner metadata is too large");
  ensureToolRunnerDir(dir);
  const path = join(dir, `${record.executionId}.json`);
  writeFileSync(path, serialized, { flag: "wx", mode: 0o600 });
  restrictToolPath(path, false);
  if (!ownerOnlyPath(path, false)) throw new Error("Tool runner record must be owner-only (0600)");
  return path;
}
function readRecord(path: string): ToolRunnerRecord | undefined {
  const entry = lstatSync(path);
  if (entry.isSymbolicLink() || !entry.isFile()) return undefined;
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fstatSync(fd);
    if (stat.size > 65536 || !stat.isFile() || (process.platform !== "win32" && (stat.uid !== process.getuid!() || (stat.mode & 0o777) !== 0o600))) return undefined;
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
  /** Host-only seam for unavailable permission proof. */
  ownerOnly?: typeof ownerOnlyPath;
  /** Require complete negative proof from enumeration, records and attestation.
   * An uncreated registry is absence; unreadable enumerated records are not.
   * Legacy callers retain their existing handling unless opted in. */
  strictDiscovery?: boolean;
} = {}): ToolRunnerRecord | undefined {
  const dirs = (options.registryDirs ?? [toolRunnerDiscoveryDir()]).filter(dir => {
    try { return readdirSync(dir).some(name => /^[a-f0-9]{32}\.json$/.test(name)); }
    catch (error) {
      if (options.strictDiscovery && (error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new Error("Tool runner discovery is indeterminate", { cause: error });
      }
      return false;
    }
  });
  if (!dirs.length) return undefined;
  const pid = options.pid ?? process.pid;
  const platform = options.platform ?? process.platform;
  const permissions = options.ownerOnly ?? ownerOnlyPath;
  const table = options.table ?? readProcessTable();
  const own = table.get(pid);
  const ancestors = new Map<number, number>();
  let current = own;
  for (let depth = 0; current && depth < 128 && !ancestors.has(current.pid); depth++) {
    ancestors.set(current.pid, depth);
    const parent = table.get(current.ppid);
    // Windows can enumerate the Idle sentinel as PID 0 with parent PID 0.
    // ParentProcessId survives parent exit on Windows. A newer creation identity
    // proves that this numeric PID has been reused, so it is not an ancestor.
    // Job membership below still examines every live authenticated record.
    const reusedParent = platform === "win32" && parent !== undefined &&
      /^\d+$/.test(current.startTime) && /^\d+$/.test(parent.startTime) &&
      BigInt(parent.startTime) > BigInt(current.startTime);
    current = reusedParent || platform === "win32" && current.ppid === 0 && parent?.pid === 0 && parent.ppid === 0
      ? undefined
      : parent;
  }
  let indeterminate = current !== undefined || !own;
  let attestationError: unknown;
  let closest: { record: ToolRunnerRecord; depth: number } | undefined;
  const accept = (record: ToolRunnerRecord) => {
    if (closest?.record.executionId === record.executionId) return;
    const depth = ancestors.get(record.pid) ?? 128;
    const nestedJob = platform === "win32" && depth === 128 && closest?.depth === 128 &&
      record.job !== undefined && closest.record.job !== undefined &&
      (options.isInJob ?? isProcessInToolJob)(record.pid, closest.record.job);
    if (!closest || depth < closest.depth || nestedJob) closest = { record, depth };
  };
  for (const dir of dirs) {
    if (!permissions(dir, true)) {
      if (options.strictDiscovery) throw new Error("Tool runner directory attestation is indeterminate");
      continue;
    }
    for (const name of readdirSync(dir).filter(name => /^[a-f0-9]{32}\.json$/.test(name))) {
      let liveCandidate = false;
      try {
        const path = join(dir, name);
        if (options.strictDiscovery && !permissions(path, false)) throw new Error("Tool runner record attestation is indeterminate");
        const record = readRecord(path);
        if (!record) {
          if (options.strictDiscovery) throw new Error("Tool runner metadata is indeterminate");
          continue;
        }
        if (table.get(record.pid)?.startTime !== record.startTime) continue;
        liveCandidate = true;
        // Legacy keeps its stale-record optimization; strict negative proof
        // authenticates the file before trusting even a stale PID/start claim.
        if (!options.strictDiscovery && !permissions(path, false)) continue;
        if (options.strictDiscovery && platform === "win32" && record.job !== `Local\\atag-${record.executionId}`) {
          throw new Error("Tool runner Job identity is indeterminate");
        }
        if (platform === "win32" && record.job) {
          if ((options.isInJob ?? isProcessInToolJob)(pid, record.job)) accept(record);
          continue;
        }
        if (ancestors.has(record.pid)) { accept(record); continue; }
        if (options.strictDiscovery && (record.group !== String(record.pid) && record.session !== String(record.pid) ||
            typeof own?.group !== "string" || !own.group || typeof own.session !== "string" || !own.session)) {
          throw new Error("Tool runner group/session identity is indeterminate");
        }
        // Runner has its own session/group. Never match the agent's terminal group.
        if (record.group === String(record.pid) && own?.group === record.group ||
            record.session === String(record.pid) && own?.session === record.session) accept(record);
      } catch (error) {
        // Strict negative proof cannot depend on liveness learned only after a
        // successful read. Legacy callers keep their live-candidate behavior.
        if (options.strictDiscovery || liveCandidate) { indeterminate = true; attestationError = error; }
      }
    }
  }
  // Keep positive evidence already collected before a cycle/depth boundary.
  // Incomplete traversal must never become permission to run as an operator.
  if (!closest && indeterminate) throw new Error(options.strictDiscovery ? "Tool runner discovery is indeterminate" : "Tool runner ancestry is indeterminate", { cause: attestationError });
  return closest?.record;
}
