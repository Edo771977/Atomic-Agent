import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

const timing = vi.hoisted(() => ({ phases: [] as { phase: string; at: number }[], blockCompiler: false }));
vi.mock("node:child_process", async importOriginal => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawn: ((command: string, args: string[], options: object) => {
    const index = args.indexOf("-Command");
    if (index >= 0 && args[index + 1]?.includes("AtomicToolJob")) {
      const mark = (phase: string) => `[Console]::Error.WriteLine('ATAG_PHASE ${phase} '+[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())\n`;
      args = [...args];
      args[index + 1] = mark("powershell") + args[index + 1]!
        .replace("# Native job API ready", mark("native-api") + "# Native job API ready")
        .replace("'@\n$job=", "'@\n" + mark("native-api") + "$job=")
        .replace("try {\n  $pipe=", "try {\n" + mark("job-owner") + "  $pipe=")
        .replace("  $files=@", mark("owner-pipe") + "  $files=@")
        .replace("  $policy=@{}", mark("identity") + "  $policy=@{}")
        .replace("  $node=", mark("records-acl") + "  $node=")
        .replace("[void][AtomicToolJob]::WaitForSingleObject", mark("job-created") + "[void][AtomicToolJob]::WaitForSingleObject")
        .replace("try { WaitForSingleObject(pi.process", 'Console.Error.WriteLine("ATAG_PHASE job-created "+DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()); try { WaitForSingleObject(pi.process');
      if (timing.blockCompiler) args[index + 1] = args[index + 1]!
        .replace(/Add-Type -TypeDefinition @'[\s\S]*?'@/, "throw 'Fixture compiler unavailable'")
        .replace(/Get-CimInstance Win32_Process -Filter "ProcessId=\$PID"/g, "$(throw 'Fixture writer WMI unavailable')");
    }
    return actual.spawn(command, args, options);
  }) as typeof actual.spawn };
});
vi.mock("node:net", async importOriginal => {
  const actual = await importOriginal<typeof import("node:net")>();
  return { ...actual, createServer: ((listener: (socket: import("node:net").Socket) => void) => actual.createServer(socket => {
    socket.on("data", chunk => {
      const role = /:(owner|runner)\n$/.exec(chunk.toString())?.[1];
      if (role) timing.phases.push({ phase: role + "-request", at: Date.now() });
    });
    listener(socket);
  })) as typeof actual.createServer };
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
    const phases = [...timing.phases, ...[...(`${errors}\n${output}`).matchAll(/ATAG_PHASE ([a-z-]+) (\d+)/g)].map(m => ({ phase: m[1]!, at: Number(m[2]) }))]
      .sort((a, b) => a.at - b.at).map(p => ({ phase: p.phase, elapsedMs: p.at - started }));
    console.log("Windows inert startup " + label + ": " + JSON.stringify({ totalMs: Date.now() - started, code, phases }));
    expect(code, errors).toBe(0);
    expect(phases.map(p => p.phase)).toEqual(expect.arrayContaining(["powershell", "native-api", "job-owner", "owner-pipe", "identity", "records-acl", "job-created", "runner-request", "command"]));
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
