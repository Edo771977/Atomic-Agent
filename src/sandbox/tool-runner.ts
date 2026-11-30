import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { toolRunnerDiscoveryDir } from "./tool-runner-registry.js";
import { powershellPath, WINDOWS_JOB_API } from "./tool-windows-job.js";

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
}
export interface ToolRunnerPayload extends ToolRunnerOptions {
  command: string;
  args: string[];
  executionId: string;
  discoveryDir: string;
}
export function spawnToolRunner(command: string, args: string[], options: ToolRunnerOptions): ChildProcess {
  const executionId = options.executionId ?? randomBytes(16).toString("hex");
  const payload: ToolRunnerPayload = { ...options, command, args, stateDir: resolve(options.stateDir), executionId,
    discoveryDir: options.discoveryDir ?? toolRunnerDiscoveryDir() };
  const entry = new URL(`./tool-runner-entry.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url);
  const nodeArgs = [
    ...(entry.pathname.endsWith(".ts") ? ["--import", import.meta.resolve("tsx")] : []),
    "--input-type=module", "-e", `const p=JSON.parse(Buffer.from(process.env.ATOMIC_INTERNAL_RUNNER_SECRET,'base64').toString('utf8'));p.env=Object.fromEntries(p.env);delete process.env.ATOMIC_INTERNAL_RUNNER_SECRET;import(${JSON.stringify(entry.href)}).then(m=>m.runToolRunner(p)).catch(e=>{console.error('Tool runner unavailable: '+e.message);process.exit(77)})`,
  ];
  // Never forward NODE_OPTIONS or a project-selected loader into the trusted runner.
  const env = { ...options.env };
  for (const name of Object.keys(env)) if (["NODE_OPTIONS", "NODE_PATH", "PYTHONPATH", "PYTHONHOME", "PSMODULEPATH"].includes(name.toUpperCase())) delete env[name];
  // Private bootstrap transport only. The command receives payload.env, never
  // this value. CLI attestation uses OS identity and owner-only records.
  env.ATOMIC_INTERNAL_RUNNER_SECRET = Buffer.from(JSON.stringify({ ...payload, env: Object.entries(payload.env) }), "utf8").toString("base64");
  if (process.platform === "win32") {
    // PowerShell owns the job until every member exits. Job assignment happens
    // before the Node runner (and therefore before any untrusted code) starts.
    const quote = (s: string): string => `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
    const nodeLine = nodeArgs.map(quote).join(" ");
    const encodedLine = Buffer.from(nodeLine, "utf8").toString("base64");
    const encodedNode = Buffer.from(process.execPath, "utf8").toString("base64");
    const script = `$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
${WINDOWS_JOB_API}
'@
$job=[AtomicToolJob]::CreateJobObject([IntPtr]::Zero,'Local\\atag-${executionId}')
if($job -eq [IntPtr]::Zero -or ![AtomicToolJob]::AssignProcessToJobObject($job,[AtomicToolJob]::GetCurrentProcess())) { throw 'Tool Job Object unavailable' }
try {
  $payload=ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:ATOMIC_INTERNAL_RUNNER_SECRET)))
  $files=@([IO.Path]::Combine($payload.discoveryDir,'${executionId}.json'),[IO.Path]::Combine($payload.stateDir,'tool-runners','${executionId}.json')) | Select-Object -Unique
  $identity=Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
  if(!$identity.CreationDate) { throw 'Tool runner process identity unavailable' }
  $policy=@{}; foreach($p in $payload.env) { if($p[0] -like 'ATOMIC_AGENT_POLICY_*') { $policy[$p[0]]=$p[1] } }
  $record=@{version=1;pid=$PID;startTime=$identity.CreationDate.ToFileTimeUtc().ToString();executionId='${executionId}';stateDir=$payload.stateDir;endpoint=$payload.endpoint;job='Local\\atag-${executionId}';policyEnv=$policy} | ConvertTo-Json -Compress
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
  }
  $node=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedNode}'))
  $line=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedLine}'))
  $code=[AtomicToolJob]::Run($node,$line)
  while([AtomicToolJob]::Active($job) -gt 1) { [Threading.Thread]::Sleep(100) }
  exit $code
} finally {
  foreach($file in $files) { if([IO.File]::Exists($file)) { [IO.File]::Delete($file) } }
  [void][AtomicToolJob]::CloseHandle($job)
}`;
    // -Command avoids the 2x UTF-16 base64 expansion of the native helper.
    env.PSModulePath = join(dirname(powershellPath()), "Modules");
    return spawn(powershellPath(), ["-NoProfile", "-NonInteractive", "-Command", script], { cwd: options.cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  }
  if (process.platform === "linux" && existsSync("/usr/bin/python3")) {
    const python = "import ctypes,os,sys\nlibc=ctypes.CDLL(None,use_errno=True)\nif libc.prctl(36,1,0,0,0)!=0: sys.stderr.write('Tool runner: subreaper unavailable; session/group fallback only\\n')\nos.execv(sys.argv[1],sys.argv[1:])";
    return spawn("/usr/bin/python3", ["-I", "-c", python, process.execPath, ...nodeArgs], { cwd: options.cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
  }
  return spawn(process.execPath, nodeArgs, { cwd: options.cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
}
