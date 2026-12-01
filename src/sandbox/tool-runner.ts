import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { isSea } from "node:sea";
import { userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { toolRunnerDiscoveryDir } from "./tool-runner-registry.js";
import { powershellPath, windowsProbeEnv, WINDOWS_JOB_API } from "./tool-windows-job.js";
import { writeToolRunnerPayload } from "./tool-runner-payload.js";

export interface ToolRunnerOptions {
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
  const executionId = options.executionId ?? randomBytes(16).toString("hex");
  const payload: ToolRunnerPayload = { ...options, command, args, stateDir: resolve(options.stateDir), executionId,
    discoveryDir: options.discoveryDir ?? toolRunnerDiscoveryDir() };
  const entry = new URL(`./tool-runner-entry.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url);
  // Node >=25.7 already strips these erasable TS modules. Resolve their .js
  // source imports locally without starting a second compiler process; cold
  // compiler startup must not consume the shell tool's first output window.
  const sourceHook = entry.pathname.endsWith(".ts")
    ? `import {registerHooks} from 'node:module';import{existsSync}from'node:fs';const root=${JSON.stringify(new URL(".", entry).href)};registerHooks({resolve(s,c,n){if(s.endsWith('.js')&&c.parentURL?.startsWith(root)){const u=new URL(s.slice(0,-3)+'.ts',c.parentURL);if(u.href.startsWith(root)&&existsSync(u))return n(u.href,c)}return n(s,c)}});`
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
    try { return track(spawn(executable, argv, spawnOptions)); }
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
Add-Type -TypeDefinition @'
${WINDOWS_JOB_API}
'@
$job=[AtomicToolJob]::CreatePrivate('Local\\atag-${executionId}')
if($job -eq [IntPtr]::Zero) { throw 'Tool Job Object unavailable' }
try {
  $pipe=New-Object IO.Pipes.NamedPipeClientStream('.', $env:ATOMIC_INTERNAL_RUNNER_PAYLOAD.Substring(9), [IO.Pipes.PipeDirection]::InOut)
  try {
    $pipe.Connect(15000)
    $utf8=New-Object Text.UTF8Encoding($false)
    $writer=New-Object IO.StreamWriter($pipe,$utf8,1024,$true)
    $writer.WriteLine($env:ATOMIC_INTERNAL_RUNNER_TOKEN+':owner'); $writer.Flush()
    $reader=New-Object IO.StreamReader($pipe,$utf8)
    $payload=ConvertFrom-Json ($reader.ReadToEnd())
  } finally { $pipe.Dispose() }
  $files=@([IO.Path]::Combine($payload.discoveryDir,'${executionId}.json'),[IO.Path]::Combine($payload.stateDir,'tool-runners','${executionId}.json')) | Select-Object -Unique
  $identity=Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
  if(!$identity.CreationDate) { throw 'Tool runner process identity unavailable' }
  $policy=@{}; foreach($p in $payload.env) { if($p[0] -like 'ATOMIC_AGENT_POLICY_*') { $policy[$p[0]]=$p[1] } }
  $record=@{version=1;pid=$PID;startTime=$identity.CreationDate.ToFileTimeUtc().ToString();executionId='${executionId}';stateDir=$payload.stateDir;endpoint=[string]$payload.endpoint;job='Local\\atag-${executionId}';policyEnv=$policy} | ConvertTo-Json -Compress
  if([Text.Encoding]::UTF8.GetByteCount($record) -gt 65536) { throw 'Tool runner metadata is too large' }
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
  foreach($file in $files) {
    $dir=[IO.Path]::GetDirectoryName($file)
    [void][IO.Directory]::CreateDirectory($dir)
    if(([IO.File]::GetAttributes($dir) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Linked runner directory refused' }
    $acl=New-Object Security.AccessControl.DirectorySecurity
    $acl.SetOwner($sid); $acl.SetAccessRuleProtection($true,$false)
    $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow')))
    [IO.Directory]::SetAccessControl($dir,$acl)
    $stream=New-Object IO.FileStream($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $bytes=[Text.Encoding]::UTF8.GetBytes($record); $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
    # Elevated tokens can default new-file ownership to Administrators; a
    # secured parent DACL does not imply the leaf's exact user ownership.
    $fileAcl=New-Object Security.AccessControl.FileSecurity
    $fileAcl.SetOwner($sid); $fileAcl.SetAccessRuleProtection($true,$false)
    $fileAcl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule($sid,'FullControl','Allow')))
    [IO.File]::SetAccessControl($file,$fileAcl)
    $secured=[IO.File]::GetAccessControl($file)
    $rules=$secured.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
    if($secured.GetOwner([Security.Principal.SecurityIdentifier]) -ne $sid -or @($rules | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference -ne $sid }).Count) { throw 'Tool runner record must be owner-only' }
  }
  $node=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedNode}'))
  $line=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedLine}'))
  $code=[AtomicToolJob]::Run($job,$node,$line)
  while([AtomicToolJob]::Active($job) -gt 0) { [Threading.Thread]::Sleep(100) }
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
