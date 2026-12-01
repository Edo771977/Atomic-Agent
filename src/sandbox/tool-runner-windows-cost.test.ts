import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

const timing = vi.hoisted(() => ({ phases: [] as { phase: string; at: number }[], blockCompiler: false, disableUtility: false }));
vi.mock("node:child_process", async importOriginal => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, execFileSync: ((command: string, args: string[], options: object) => {
    const index = args.indexOf("-EncodedCommand");
    if (timing.disableUtility && index >= 0) {
      args = [...args];
      args[index + 1] = Buffer.from("$PSModuleAutoLoadingPreference='None'\n" + Buffer.from(args[index + 1]!, "base64").toString("utf16le"), "utf16le").toString("base64");
    }
    const rawIndex = args.indexOf("-Command");
    if (timing.disableUtility && rawIndex >= 0) { args = [...args]; args[rawIndex + 1] = "$PSModuleAutoLoadingPreference='None'\n" + args[rawIndex + 1]; }
    return actual.execFileSync(command, args, options);
  }) as typeof actual.execFileSync, spawn: ((command: string, args: string[], options: object) => {
    const index = args.indexOf("-Command");
    if (index >= 0 && args[index + 1]?.includes("AtomicToolJob")) {
      const mark = (phase: string) => `[Console]::Error.WriteLine('ATAG_PHASE ${phase} '+[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())\n`;
      args = [...args];
      args[index + 1] = mark("powershell") + args[index + 1]!
        .replace("# Native job API ready", mark("native-api") + "# Native job API ready")
        .replace("'@\n$job=", "'@\n" + mark("native-api") + "$job=")
        .replace("try {\n  $pipe=", "try {\n" + mark("job-owner") + "  $pipe=")
        .replace("    $pipe.Connect(15000)", mark("pipe-created") + "    $pipe.Connect(15000)\n" + mark("pipe-connected"))
        .replace("    $writer=", mark("utf8-created") + "    $writer=")
        .replace("    $writer.WriteLine", mark("writer-created") + "    $writer.WriteLine")
        .replace("    $reader=", mark("token-flushed") + "    $reader=")
        .replace("[void][Reflection.Assembly]::Load('System.Web.Extensions", mark("reader-created") + "[void][Reflection.Assembly]::Load('System.Web.Extensions")
        .replace("    $payload=$atomicJson.DeserializeObject($reader.ReadToEnd())", mark("json-ready") + "    $fixtureBody=$reader.ReadToEnd()\n" + mark("body-read") + "    $payload=$atomicJson.DeserializeObject($fixtureBody)\n" + mark("json-decoded"))
        .replace("    $payload=ConvertFrom-Json ($reader.ReadToEnd())", mark("reader-created") + "    $fixtureBody=$reader.ReadToEnd()\n" + mark("body-read") + "    $payload=ConvertFrom-Json $fixtureBody\n" + mark("json-decoded"))
        .replace("  $files=@", mark("owner-pipe") + "  $files=@")
        .replace("  $files=[", mark("owner-pipe") + "  $files=[")
        .replace("  $policy=@{}", mark("identity") + "  $policy=@{}")
        .replace("  $node=", mark("records-acl") + "  $node=")
        .replace("[void][AtomicToolJob]::WaitForSingleObject", mark("job-created") + "[void][AtomicToolJob]::WaitForSingleObject")
        .replace("try { WaitForSingleObject(pi.process", 'Console.Error.WriteLine("ATAG_PHASE job-created "+DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()); try { WaitForSingleObject(pi.process');
      if (timing.blockCompiler) args[index + 1] = args[index + 1]!
        .replace(/Add-Type -TypeDefinition @'[\s\S]*?'@/, "throw 'Fixture compiler unavailable'")
        .replace(/Get-CimInstance Win32_Process -Filter "ProcessId=\$PID"/g, "$(throw 'Fixture writer WMI unavailable')");
      if (timing.disableUtility) args[index + 1] = "$PSModuleAutoLoadingPreference='None'\n" + args[index + 1];
    }
    return actual.spawn(command, args, options);
  }) as typeof actual.spawn };
});
vi.mock("node:net", async importOriginal => {
  const actual = await importOriginal<typeof import("node:net")>();
  return { ...actual, createServer: ((listener: (socket: import("node:net").Socket) => void) => {
    const server = actual.createServer(socket => {
    timing.phases.push({ phase: "accept", at: Date.now() });
    let handshake = "", role: string | undefined;
    socket.on("data", chunk => {
      handshake += chunk.toString();
      role = /:(owner|runner)\r?\n$/.exec(handshake)?.[1];
      if (role) timing.phases.push({ phase: role + "-token", at: Date.now() });
    });
    const end = socket.end.bind(socket);
    socket.end = ((...args: any[]) => {
      timing.phases.push({ phase: (role ?? "unknown") + "-write", at: Date.now() });
      const callbackIndex = args.findIndex(arg => typeof arg === "function");
      if (callbackIndex >= 0) {
        const callback = args[callbackIndex];
        args[callbackIndex] = (...values: any[]) => { timing.phases.push({ phase: (role ?? "unknown") + "-end", at: Date.now() }); callback(...values); };
      }
      return (end as (...values: any[]) => import("node:net").Socket)(...args);
    }) as typeof socket.end;
    listener(socket);
    });
    server.once("listening", () => timing.phases.push({ phase: "listener-ready", at: Date.now() }));
    return server;
  }) as typeof actual.createServer };
});
import { spawnToolRunner } from "./tool-runner.js";

it.skipIf(process.platform !== "win32").each(["cold", "second", "third"])("measures inert native startup phases: %s", async label => {
  const root = mkdtempSync(join(tmpdir(), "atag-startup-cost-"));
  timing.phases = [];
  const started = Date.now();
  let output = "", errors = "";
  try {
    const child = spawnToolRunner(process.execPath, ["-e", "console.log('ATAG_PHASE command '+Date.now())"], {
      cwd: root, stateDir: root, discoveryDir: join(root, "discovery"), env: {},
    });
    child.stdin!.end();
    child.stdout!.on("data", chunk => { output += chunk; });
    child.stderr!.on("data", chunk => { errors += chunk; });
    const code = await new Promise((resolve, reject) => { child.on("close", resolve); child.on("error", reject); });
    const phases = [...timing.phases, ...[...(`${errors}\n${output}`).matchAll(/ATAG_PHASE ([a-z0-9-]+) (\d+)/g)].map(m => ({ phase: m[1]!, at: Number(m[2]) }))]
      .sort((a, b) => a.at - b.at).map(p => ({ phase: p.phase, elapsedMs: p.at - started }));
    console.log("Windows inert startup " + label + ": " + JSON.stringify({ totalMs: Date.now() - started, code, phases }));
    expect(code, errors).toBe(0);
    expect(phases.map(p => p.phase)).toEqual(expect.arrayContaining(["powershell", "native-api", "job-owner", "pipe-created", "pipe-connected", "reader-created", "body-read", "json-decoded", "owner-token", "owner-write", "owner-end", "owner-pipe", "identity", "records-acl", "job-created", "runner-token", "command"]));
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);

it.skipIf(process.platform !== "win32")("executes an inert command with the external CSharp compiler and writer WMI unavailable", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-no-compiler-"));
  timing.blockCompiler = true;
  try {
    const child = spawnToolRunner(process.execPath, ["-e", "console.log('inert')"], { cwd: root, stateDir: root, discoveryDir: join(root, "discovery"), env: {} });
    let output = "", errors = "";
    child.stdin!.end(); child.stdout!.on("data", chunk => { output += chunk; }); child.stderr!.on("data", chunk => { errors += chunk; });
    const code = await new Promise((resolve, reject) => { child.on("close", resolve); child.on("error", reject); });
    expect({ code, output: output.trim() }, errors).toEqual({ code: 0, output: "inert" });
  } finally { timing.blockCompiler = false; rmSync(root, { recursive: true, force: true }); }
}, 30_000);

it.skipIf(process.platform !== "win32")("executes an inert command with Utility autoload disabled", async () => {
  const root = mkdtempSync(join(tmpdir(), "atag-no-utility-è-😀-"));
  const value = 'caffè 😀 "quoted" \\ backslash\nnewline', executionId = "b".repeat(32);
  timing.disableUtility = true;
  try {
    const program = `let stdin='';process.stdin.on('data',x=>stdin+=x);process.stdin.on('end',()=>console.log(JSON.stringify({argument:process.argv[1],env:process.env.INERT_UTF8,policy:JSON.parse(require('node:fs').readFileSync(${JSON.stringify(join(root, "tool-runners", executionId + ".json"))},'utf8')).policyEnv.ATOMIC_AGENT_POLICY_INERT,stdin})))`;
    const child = spawnToolRunner(process.execPath, ["-e", program, value], { cwd: root, stateDir: root, discoveryDir: join(root, "tool-runners"), env: { INERT_UTF8: value, ATOMIC_AGENT_POLICY_INERT: value }, executionId });
    let output = "", errors = "";
    child.stdin!.end("inert input"); child.stdout!.setEncoding("utf8"); child.stdout!.on("data", chunk => { output += chunk; }); child.stderr!.on("data", chunk => { errors += chunk; });
    const code = await new Promise((resolve, reject) => { child.on("close", resolve); child.on("error", reject); });
    expect(code, errors).toBe(0);
    expect(JSON.parse(output)).toEqual({ argument: value, env: value, policy: value, stdin: "inert input" });
  } finally { timing.disableUtility = false; rmSync(root, { recursive: true, force: true }); }
}, 30_000);

it.skipIf(process.platform !== "win32")("secures registry records with Utility autoload disabled", async () => {
  const { writeToolRunnerRecord, ownerOnlyPath } = await import("./tool-runner-registry.js");
  const root = mkdtempSync(join(tmpdir(), "atag-registry-no-utility-"));
  timing.disableUtility = true;
  try {
    const path = writeToolRunnerRecord(root, { version: 1, pid: process.pid, startTime: "inert", executionId: "c".repeat(32), stateDir: root, endpoint: "" });
    expect(ownerOnlyPath(root, true)).toBe(true);
    expect(ownerOnlyPath(path, false)).toBe(true);
  } finally { timing.disableUtility = false; rmSync(root, { recursive: true, force: true }); }
}, 30_000);

it.skipIf(process.platform !== "win32")("reads the real process table with Utility autoload disabled", async () => {
  const { readProcessTable } = await import("./tool-process-identity.js");
  timing.disableUtility = true;
  try {
    const identity = readProcessTable().get(process.pid);
    expect(identity?.pid).toBe(process.pid);
    expect(identity?.ppid).toBe(process.ppid);
    expect(identity?.startTime).toMatch(/^\d+0$/);
  } finally { timing.disableUtility = false; }
});
