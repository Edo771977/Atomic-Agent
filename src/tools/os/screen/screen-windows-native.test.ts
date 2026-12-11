import { expect, it } from "vitest";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import { approvalRequestPayload } from "../../../sidecar/approval-payload.js";
import { ToolRegistry } from "../../tool-registry.js";
import { createScenarioStore } from "../../browser/scenario-store.js";
import { createWindowsScreenAdapter } from "./screen-windows-adapter.js";
import { captureWindowsUia, WINDOWS_UIA_SCRIPT, windowsUiaEnvironment, windowsUiaExecutable } from "./screen-windows-uia.js";

// Own disposable WinForms process; no user's application is selected or inspected.
const sentinel = "InertUiaPasswordSentinel93m";
const fixtureScript = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$f=[Windows.Forms.Form]::new(); $f.Text='Atomic inert UIA fixture'; $f.Width=420; $f.Height=220
$city=[Windows.Forms.TextBox]::new(); $city.Location=[Drawing.Point]::new(20,20); $city.Text='Ordinary city'; $city.AccessibleName='City'; $city.Width=200; $f.Controls.Add($city)
$password=[Windows.Forms.TextBox]::new(); $password.Location=[Drawing.Point]::new(20,60); $password.UseSystemPasswordChar=$true; $password.Text='InertUiaPasswordSentinel93m'; $password.AccessibleName='Private field'; $f.Controls.Add($password)
$secret=[Windows.Forms.TextBox]::new(); $secret.Location=[Drawing.Point]::new(20,100); $secret.Text='InertUiaPasswordSentinel93m'; $secret.AccessibleName='API token'; $f.Controls.Add($secret)
$f.Add_Shown({ [Console]::Out.WriteLine(('{"pid":'+$PID+',"window":'+$f.Handle.ToInt64()+'}')); [Console]::Out.Flush() })
[void]$f.Show()
[Windows.Forms.Application]::Run($f)
`;
it.runIf(process.platform === "win32")("reads an own native WinForms window, omits IsPassword and sensitive fields, and leaves no fixture process", async () => {
  const root = mkdtempSync(join(tmpdir(), "UIA ordinary città ")); const directory = join(root, "nested app with spaces"); mkdirSync(directory);
  const fixture = join(directory, "ordinary form.ps1"); writeFileSync(fixture, fixtureScript);
  const mode = (Number(process.env.ATOMIC_AGENT_TEST_ITERATION ?? "1") - 1) % 4;
  let work = directory, drive: string | undefined;
  if (mode === 1) { work = join(root, "internal alias"); symlinkSync(directory, work, "junction"); }
  if (mode === 2) {
    const script = join(root, "short.vbs"); writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
    work = execFileSync("cscript.exe", ["//Nologo", script, directory], { encoding: "utf8", windowsHide: true }).trim(); expect(work).toContain("~");
  }
  if (mode === 3) { drive = ["X:", "Y:", "Z:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined(); execFileSync("subst", [drive!, root], { windowsHide: true }); work = drive + "\\nested app with spaces"; }
  const proc = spawn(windowsUiaExecutable(), ["-NoProfile", "-NonInteractive", "-STA", "-File", join(work, "ordinary form.ps1")], { windowsHide: true, shell: false, cwd: work, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = ""; proc.stderr.on("data", chunk => { stderr += String(chunk); });
  try {
    const target = await new Promise<{ pid: number; window: number }>((resolve, reject) => {
      let text = ""; const timer = setTimeout(() => reject(Error("Own fixture did not become ready: " + stderr)), 15000);
      proc.once("error", error => { clearTimeout(timer); reject(error); });
      proc.once("exit", () => { clearTimeout(timer); reject(Error("Own fixture exited: " + stderr)); });
      proc.stdout.on("data", chunk => { text += String(chunk); if (text.includes("\n")) { clearTimeout(timer); try { resolve(JSON.parse(text.trim())); } catch { reject(Error("Invalid own fixture identity")); } } });
    });
    expect(target.pid).toBe(proc.pid); expect(target.window).toBeGreaterThan(0);
    const requests: unknown[] = [], payloads: unknown[] = [], trace: unknown[] = [], rawCaptures: string[] = [];
    const gate = new ApprovalGate({ level: 5, emit: request => { requests.push(request); payloads.push(approvalRequestPayload(request, gate)); gate.resolve({ approvalId: request.approvalId, approved: true, grant: "category" }); } });
    const approval = { approvalRequired: true, approvals: gate };
    const context = { sessionId: "native-uia", workingDir: work, stepIndex: 0, signal: new AbortController().signal };
    const store = createScenarioStore({ stateDir: () => join(root, "state"), memoryEnabled: () => true, readRoots: () => [root], protectedInputs: () => [], checkRead: async () => null, approval });
    mkdirSync(join(root, "state"));
    await store.save(JSON.stringify({ version: 1, name: "ordinary", createdAt: "2026-12-11T00:00:00.000Z", params: [], steps: [{ kind: "screen" }] }), context);
    requests.length = 0; payloads.length = 0;
    const adapter = createWindowsScreenAdapter({ enabled: true, approval, target: () => ({ ...target, sessionId: context.sessionId, appId: "fixture.Ordinary città", generation: "own-window:1" }),
      capture: async (chosen, signal) => { const raw = await captureWindowsUia(chosen, signal); rawCaptures.push(raw); return raw; } });
    const registry = new ToolRegistry({ onDispatch: (name, args) => { trace.push([name, args]); }, knownSecrets: () => [] });
    registry.register({ name: "screen.elements", description: "Own UIA fixture", readonly: true, run: async (_args, ctx) => { const result = await adapter.snapshot(ctx); return { tool: "screen.elements", status: "ok", summary: JSON.stringify(result), details: { worldSnapshot: { text: JSON.stringify(result) } }, truncated: result.truncated }; } });
    const result = await registry.invoke("screen.elements", {}, context); trace.push(result);
    expect(result.status).toBe("ok"); expect(result.summary).toContain("Ordinary city");
    expect(result.summary).not.toContain("Private field"); expect(result.summary).not.toContain("API token");
    expect(requests).toHaveLength(1); expect(requests[0]).toMatchObject({ category: "screen_capture", askEveryLevel: true, oneShot: true });
    const storeText = readFileSync(join(root, "state/scenarios/store.json"), "utf8");
    expect(JSON.stringify({ requests, payloads, trace, result, rawCaptures, storeText })).not.toContain(sentinel);
    expect(storeText).not.toContain("Ordinary city"); expect(rawCaptures).toHaveLength(1);
    if (process.env.ATOMIC_AGENT_UIA_RECORDING_PATH) writeFileSync(process.env.ATOMIC_AGENT_UIA_RECORDING_PATH, rawCaptures[0]!);
    const cancellation = new AbortController(); const cancelled = captureWindowsUia({ ...target, sessionId: context.sessionId, appId: "fixture.editor", generation: "own-window:1" }, cancellation.signal);
    const stopped = expect(cancelled).rejects.toThrow(/refused|cancelled/); setTimeout(() => cancellation.abort(), 100); await stopped;
    const audit = String.raw`Add-Type -AssemblyName System.Management
$t=ConvertFrom-Json ([Console]::In.ReadToEnd())
$q=[System.Management.ManagementObjectSearcher]::new(('SELECT ProcessId,CommandLine FROM Win32_Process WHERE ParentProcessId='+[int]$t.parent))
try { $count=0; foreach($p in $q.Get()) { if($p.CommandLine -and $p.CommandLine.Contains($t.encoded)) { $count++ } }; [Console]::Out.Write($count) } finally { $q.Dispose() }`;
    const remaining = execFileSync(windowsUiaExecutable(), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(audit, "utf16le").toString("base64")], { input: JSON.stringify({ parent: process.pid, encoded: Buffer.from(WINDOWS_UIA_SCRIPT, "utf16le").toString("base64") }), encoding: "utf8", env: windowsUiaEnvironment(), windowsHide: true, timeout: 10000 });
    expect(remaining.trim()).toBe("0");
    console.info(JSON.stringify({ proof: "executed", fixture: "own native WinForms", pathMode: ["spaces", "junction", "8.3", "non-C-subst"][mode], captures: 1, consents: 1, sentinelOccurrences: 0, ordinaryFieldReadable: true, cancelledHelpersRemaining: 0 }));
  } finally {
    if (proc.pid && proc.exitCode === null) { execFileSync("taskkill.exe", ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true }); await Promise.race([once(proc, "exit"), new Promise(resolve => setTimeout(resolve, 3000))]); }
    expect(proc.exitCode !== null || proc.signalCode !== null).toBe(true);
    if (drive) execFileSync("subst", [drive, "/d"], { windowsHide: true });
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}, 45000);
