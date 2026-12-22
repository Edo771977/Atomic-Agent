import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { isSea } from "node:sea";
import { userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { toolRunnerDiscoveryDir } from "./tool-runner-registry.js";
import { powershellPath, windowsProbeEnv, WINDOWS_JOB_API } from "./tool-windows-job.js";
import { writeToolRunnerPayload } from "./tool-runner-payload.js";
import { WINDOWS_JSON_API } from "./tool-windows-json.js";
import type { PrivateCacheLease } from "./sandbox-private-cache.js";

export interface ToolRunnerOptions {
  /** Host-only liveness pipe. Linux only; other platforms refuse this mode. */
  killOnOwnerExit?: boolean;
  /** Filter bytes from the host sandbox, delivered through the authenticated bootstrap. */
  seccompFilter?: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  stateDir: string;
  /** Tests only: disposable OS account discovery root. Never supplied by tool arguments. */
  discoveryDir?: string;
  executionId?: string;
  endpoint?: string;
  windowsVerbatimArguments?: boolean;
  shell?: boolean | string;
  /** Host-only seam for testing the documented Linux fallback. */
  linuxSubreaper?: false;
  /** Host-only private cache ownership; never selected from command environment. */
  privateCache?: PrivateCacheLease;
}
export interface ToolRunnerPayload extends ToolRunnerOptions {
  command: string;
  args: string[];
  executionId: string;
  discoveryDir: string;
}
const COMMAND_PID = Symbol("attested command PID");
type RunnerChild = ChildProcess & { [COMMAND_PID]?: number };
export function toolRunnerCommandPid(child: ChildProcess): number | undefined { return (child as RunnerChild)[COMMAND_PID]; }
function trackCommandPid(child: ChildProcess, payload: ToolRunnerPayload): ChildProcess {
  const path = join(payload.stateDir, "tool-runners", `${payload.executionId}.command.json`);
  const timer = setInterval(() => {
    try {
      const data = JSON.parse(readFileSync(path, "utf8")) as { pid: number };
      if (Number.isSafeInteger(data.pid) && data.pid > 0) { (child as RunnerChild)[COMMAND_PID] = data.pid; clearInterval(timer); }
    } catch { /* trusted bootstrap has not launched the command yet */ }
  }, 20);
  timer.unref();
  const done = () => { clearInterval(timer); try { unlinkSync(path); } catch { /* no command was launched */ } };
  child.once("close", done); child.once("error", done);
  return child;
}
export function spawnToolRunner(command: string, args: string[], options: ToolRunnerOptions): ChildProcess {
  if (options.killOnOwnerExit && process.platform !== "linux") throw new Error("Owner-supervised tool runner unavailable.");
  const executionId = options.executionId ?? randomBytes(16).toString("hex");
  const payload: ToolRunnerPayload = { ...options, command, args, stateDir: resolve(options.stateDir), executionId,
    discoveryDir: options.discoveryDir ?? toolRunnerDiscoveryDir() };
  if (process.platform === "win32" && options.privateCache) throw new Error("Private cache cleanup requires a POSIX sandbox runner.");
  const entry = new URL(`./tool-runner-entry.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url);
  // Node >=25.7 already strips these erasable TS modules. Resolve their .js
  // source imports locally without starting a second compiler process; cold
  // compiler startup must not consume the shell tool's first output window.
  const sourceHook = entry.pathname.endsWith(".ts")
    ? `import {registerHooks} from 'node:module';import{existsSync}from'node:fs';const root=${JSON.stringify(new URL(".", entry).href)};registerHooks({resolve(s,c,n){if(s.endsWith('.js')&&c.parentURL?.startsWith(root)){const u=new URL(s.slice(0,-3)+'.ts',c.parentURL);if((u.href.startsWith(root)||u.href===new URL('../native/windows-process.ts',root).href)&&existsSync(u))return n(u.href,c)}return n(s,c)}});`
    : "";
  const nodeArgs = isSea() ? ["--internal-tool-runner"] : [
    "--input-type=module", "-e", `${sourceHook}const path=process.env.ATOMIC_INTERNAL_RUNNER_PAYLOAD,token=process.env.ATOMIC_INTERNAL_RUNNER_TOKEN;delete process.env.ATOMIC_INTERNAL_RUNNER_PAYLOAD;delete process.env.ATOMIC_INTERNAL_RUNNER_TOKEN;import(${JSON.stringify(new URL(`./tool-runner-payload.${entry.pathname.endsWith(".ts") ? "ts" : "js"}`, import.meta.url).href)}).then(m=>m.readToolRunnerPayload(path,token)).then(p=>import(${JSON.stringify(entry.href)}).then(m=>m.runToolRunner(p))).catch(e=>{console.error('Tool runner unavailable: '+e.message);process.exit(77)})`,
  ];
  // Never forward NODE_OPTIONS or a project-selected loader into the trusted runner.
  const env: NodeJS.ProcessEnv = process.platform === "win32" ? windowsProbeEnv() : { PATH: "/usr/bin:/bin", HOME: userInfo().homedir, LANG: "C.UTF-8" };
  // Private bootstrap transport only. The command receives payload.env, never
  // this value. CLI attestation uses OS identity and owner-only records.
  const transport = writeToolRunnerPayload(payload);
  env.ATOMIC_INTERNAL_RUNNER_PAYLOAD = transport.path;
  env.ATOMIC_INTERNAL_RUNNER_TOKEN = transport.token;
  const track = (child: ChildProcess) => {
    child.once("close", transport.cleanup); child.once("error", transport.cleanup);
    return trackCommandPid(child, payload);
  };
  const launch = (executable: string, argv: string[], spawnOptions: SpawnOptions) => {
    try {
      const child = track(spawn(executable, argv, { ...spawnOptions,
        ...(options.killOnOwnerExit ? { stdio: ["pipe", "pipe", "pipe", "pipe"] } : {}) }));
      // The write end stays open for this owner's lifetime but does not keep
      // an idle owner alive. SIGKILL/crash closes it in the kernel.
      if (options.killOnOwnerExit) (child.stdio[3] as { unref?: () => void } | null)?.unref?.();
      return child;
    }
    catch (error) { transport.cleanup(); throw error; }
  };
  if (process.platform === "win32") {
    // PowerShell owns the job from outside it. Creation-time job attributes
    // contain the runner before its first instruction. Owner death kills the job.
    const quote = (s: string): string => `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
    const nodeLine = nodeArgs.map(quote).join(" ");
    const encodedLine = Buffer.from(nodeLine, "utf8").toString("base64");
    const encodedNode = Buffer.from(process.execPath, "utf8").toString("base64");
    const script = `$ErrorActionPreference='Stop'
${WINDOWS_JOB_API}
$job=New-AtomicToolJob 'Local\\atag-${executionId}'
if($job -eq [IntPtr]::Zero) { throw 'Tool Job Object unavailable' }
try {
  $pipe=[System.IO.Pipes.NamedPipeClientStream]::new('.', $env:ATOMIC_INTERNAL_RUNNER_PAYLOAD.Substring(9), [IO.Pipes.PipeDirection]::InOut)
  try {
    $pipe.Connect(15000)
    $utf8=[System.Text.UTF8Encoding]::new($false)
    $writer=[System.IO.StreamWriter]::new($pipe,$utf8,1024,$true)
    $writer.WriteLine($env:ATOMIC_INTERNAL_RUNNER_TOKEN+':owner'); $writer.Flush()
    $reader=[System.IO.StreamReader]::new($pipe,$utf8)
    ${WINDOWS_JSON_API}
    $payload=$atomicJson.DeserializeObject($reader.ReadToEnd())
  } finally { $pipe.Dispose() }
  $files=[System.Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
  [void]$files.Add([IO.Path]::Combine($payload.discoveryDir,'${executionId}.json'))
  [void]$files.Add([IO.Path]::Combine($payload.stateDir,'tool-runners','${executionId}.json'))
  $startTime=Get-AtomicToolStartTime
  if(!$startTime) { throw 'Tool runner process identity unavailable' }
  $policy=@{}; foreach($p in $payload.env) { if($p[0] -like 'ATOMIC_AGENT_POLICY_*') { $policy[$p[0]]=$p[1] } }
  $record=$atomicJson.Serialize(@{version=1;pid=$PID;startTime=$startTime;executionId='${executionId}';stateDir=$payload.stateDir;endpoint=[string]$payload.endpoint;job='Local\\atag-${executionId}';policyEnv=$policy})
  if([Text.Encoding]::UTF8.GetByteCount($record) -gt 65536) { throw 'Tool runner metadata is too large' }
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
  foreach($file in $files) {
    $dir=[IO.Path]::GetDirectoryName($file)
    [void][IO.Directory]::CreateDirectory($dir)
    if(([IO.File]::GetAttributes($dir) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Linked runner directory refused' }
    $acl=[System.Security.AccessControl.DirectorySecurity]::new()
    $acl.SetOwner($sid); $acl.SetAccessRuleProtection($true,$false)
    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    [IO.Directory]::SetAccessControl($dir,$acl)
    $stream=[System.IO.FileStream]::new($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $bytes=[Text.Encoding]::UTF8.GetBytes($record); $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
    # Elevated tokens can default new-file ownership to Administrators; a
    # secured parent DACL does not imply the leaf's exact user ownership.
    $fileAcl=[System.Security.AccessControl.FileSecurity]::new()
    $fileAcl.SetOwner($sid); $fileAcl.SetAccessRuleProtection($true,$false)
    $fileAcl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'))
    [IO.File]::SetAccessControl($file,$fileAcl)
    $secured=[IO.File]::GetAccessControl($file)
    $rules=$secured.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if($secured.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid -or @($rules | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference -ne $sid }).Count) { throw 'Tool runner record must be owner-only' }
  }
  $node=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedNode}'))
  $line=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedLine}'))
  $code=Start-AtomicToolJob $job $node $line
  while((Get-AtomicToolJobActive $job) -gt 0) { [Threading.Thread]::Sleep(100) }
  exit $code
} finally {
  foreach($file in $files) { if([IO.File]::Exists($file)) { [IO.File]::Delete($file) } }
  [void][AtomicToolJob]::CloseHandle($job)
}`;
    // -Command avoids the 2x UTF-16 base64 expansion of the native helper.
    env.PSModulePath = join(dirname(powershellPath()), "Modules");
    return launch(powershellPath(), ["-NoProfile", "-NonInteractive", "-Command", script], { cwd: options.cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  }
  if (process.platform === "linux" && options.linuxSubreaper !== false && existsSync("/usr/bin/python3")) {
    const python = "import ctypes,os,sys\nlibc=ctypes.CDLL(None,use_errno=True)\nif libc.prctl(36,1,0,0,0)!=0: sys.stderr.write('Tool runner: subreaper unavailable; session/group fallback only\\n')\nos.execv(sys.argv[1],sys.argv[1:])";
    return launch("/usr/bin/python3", ["-I", "-c", python, process.execPath, ...nodeArgs], { cwd: options.cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
  }
  return launch(process.execPath, nodeArgs, { cwd: options.cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
}
