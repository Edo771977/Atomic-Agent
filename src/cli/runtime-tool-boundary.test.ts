import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { createToolExecution, runInToolExecution } from "../approval/tool-execution-context.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import { spawnAttestedCommand } from "../sandbox/spawn-attested-command.js";
import { spawnToolRunner } from "../sandbox/tool-runner.js";
import { buildOsShellTool } from "../tools/os/shell/shell.js";
import * as guard from "../tools/os/shell-command-guard/index.js";

const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "atag-cli-boundary-")); roots.push(root);
  const discoveryDir = join(root, "discovery");
  const module = new URL("./runtime-tool-boundary.ts", import.meta.url).href;
  const code = `import(${JSON.stringify(module)}).then(async m=>{const result=await m.enforceCliToolBoundary(['import','--help'],{registryDirs:[${JSON.stringify(discoveryDir)}]});console.log(result===undefined?'allowed':'refused');process.exitCode=result??0})`;
  return { root, discoveryDir, args: ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", code] };
}
function collect(child: ReturnType<typeof spawn>) {
  let stdout = "", stderr = "";
  child.stdout!.on("data", bytes => { stdout += bytes; }); child.stderr!.on("data", bytes => { stderr += bytes; });
  child.stdin?.end();
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    child.on("error", reject); child.on("close", code => resolve({ code, stdout, stderr }));
  });
}
it("outside a tool runner the inert CLI operation needs no consent", async () => {
  const f = fixture();
  expect(await collect(spawn(process.execPath, f.args, { cwd: f.root, env: {}, windowsHide: true }))).toMatchObject({ code: 0, stdout: "allowed\n" });
}, 30_000);
it("an environment-cleared indirect CLI requests one real approval", async () => {
  const f = fixture(); let prompts = 0;
  const gate = new ApprovalGate({ level: 5, emit: req => { prompts++; gate.resolve({ approvalId: req.approvalId, approved: true }); } });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "os.shell.run", workdir: f.root, stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  const indirect = `require('node:child_process').spawnSync(${JSON.stringify(process.execPath)},${JSON.stringify(f.args)},{env:{},stdio:'inherit'});`;
  const child = runInToolExecution(context, () => spawnAttestedCommand(process.execPath, ["-e", indirect], { cwd: f.root, env: { ATOMIC_AGENT_TOOL_CHILD: "1" } }));
  expect(await collect(child)).toMatchObject({ code: 0, stdout: "allowed\n", stderr: "" });
  expect(prompts).toBe(1);
}, 45_000);
it("a headless registered runner refuses before the inert operation", async () => {
  const f = fixture();
  const gate = new ApprovalGate({ level: 5, emit: () => { throw new Error("no host"); } });
  gate.setSessionPolicy("fixture", { onPrompt: "refuse", reason: "headless" });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "verify.run", workdir: f.root, stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  const child = runInToolExecution(context, () => spawnAttestedCommand(process.execPath, f.args, { cwd: f.root, env: { ATOMIC_AGENT_TOOL_CHILD: "1" } }));
  const result = await collect(child);
  expect(result.code).toBe(77); expect(result.stdout).toBe("refused\n"); expect(result.stderr).toContain("consent");
}, 45_000);
it("refuses an unmarked real child when its registered runner has no consent channel", async () => {
  const f = fixture();
  const child = spawnToolRunner(process.execPath, f.args, { cwd: f.root, env: {}, stateDir: f.root, discoveryDir: f.discoveryDir });
  const result = await collect(child);
  expect(result.code).toBe(77); expect(result.stdout).toBe("refused\n"); expect(result.stderr).toContain("consent");
}, 30_000);
it.each([false, true])("a textual one-shot is reused once by the same real execution (explicit fixture=%s)", async explicit => {
  if (explicit) vi.spyOn(guard, "checkShellCommandGuard").mockReturnValue({ action: "approval_required", rule: "fixture.explicit", reason: "inert fixture", requireExplicitDecision: true });
  const f = fixture(); let prompts = 0;
  const gate = new ApprovalGate({ level: 5, emit: req => { prompts++; gate.resolve({ approvalId: req.approvalId, approved: true }); } });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "os.shell.run", workdir: f.root, stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  const cliDir = join(f.root, "dist", "cli"); mkdirSync(cliDir, { recursive: true });
  const entry = join(cliDir, "index.js"); writeFileSync(entry, f.args.at(-1)!);
  const tool = buildOsShellTool({ approvals: gate, approvalRequired: true, defaultTimeoutMs: 0 });
  const result = await runInToolExecution(context, async () => {
    return tool.run({ cmd: process.execPath, args: ["--import", import.meta.resolve("tsx"), entry, "import", "--help"] }, { workingDir: f.root, sessionId: "fixture", stepIndex: 0, signal: context.signal });
  });
  expect(result.status).toBe("ok"); expect(result.summary).toContain("allowed");
  expect(prompts).toBe(1);
}, 45_000);
it("keeps a detached, environment-cleared CLI inside the real runner", async () => {
  const f = fixture(); let prompts = 0;
  const gate = new ApprovalGate({ level: 5, emit: req => { prompts++; gate.resolve({ approvalId: req.approvalId, approved: true }); } });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "verify.run", workdir: f.root, stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  const script = `require('node:child_process').spawn(${JSON.stringify(process.execPath)},${JSON.stringify(f.args)},{env:{},detached:true,stdio:'inherit',windowsHide:true}).unref()`;
  const child = runInToolExecution(context, () => spawnAttestedCommand(process.execPath, ["-e", script], { cwd: f.root, env: { ATOMIC_AGENT_TOOL_CHILD: "1" } }));
  expect(await collect(child)).toMatchObject({ code: 0, stdout: "allowed\n", stderr: "" }); expect(prompts).toBe(1);
}, 45_000);
it("restores hard child refusals after the marker and state selection were changed", async () => {
  const f = fixture();
  const boundary = new URL("./runtime-tool-boundary.ts", import.meta.url).href;
  const policy = new URL("./policy-command.ts", import.meta.url).href;
  f.args[f.args.length - 1] = `delete process.env.ATOMIC_AGENT_TOOL_CHILD;process.env.ATOMIC_AGENT_STATE_DIR='invalid';import(${JSON.stringify(boundary)}).then(async m=>{await m.enforceCliToolBoundary(['policy','show'],{registryDirs:[${JSON.stringify(f.discoveryDir)}]});process.exitCode=await (await import(${JSON.stringify(policy)})).policyCommand(['show']);})`;
  const gate = new ApprovalGate({ level: 5, emit: () => { throw new Error("hard refusals must not ask"); } });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "os.shell.run", workdir: f.root, stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  const child = runInToolExecution(context, () => spawnAttestedCommand(process.execPath, f.args, { cwd: f.root, env: { ATOMIC_AGENT_TOOL_CHILD: "1" } }));
  const result = await collect(child); expect(result.code).toBe(1); expect(result.stderr).toContain("operator");
}, 45_000);

it("keeps actual imports operator-only even after runtime approval", async () => {
  const f = fixture();
  const importer = new URL("./import-command.ts", import.meta.url).href;
  const boundary = new URL("./runtime-tool-boundary.ts", import.meta.url).href;
  const source = join(f.root, "source"); mkdirSync(source);
  writeFileSync(join(source, "config.json"), '{"version":80}');
  f.args[f.args.length - 1] = `import(${JSON.stringify(boundary)}).then(async m=>{const argv=['import','atomic-agent','--source',${JSON.stringify(source)},'--yes'];const result=await m.enforceCliToolBoundary(argv,{registryDirs:[${JSON.stringify(f.discoveryDir)}]});process.exitCode=result??await(await import(${JSON.stringify(importer)})).importCommand(argv.slice(1));})`;
  const gate = new ApprovalGate({ level: 5, emit: req => { gate.resolve({ approvalId: req.approvalId, approved: true }); } });
  const context = createToolExecution({ approvals: gate, sessionId: "fixture", tool: "os.shell.run", workdir: f.root, stateDir: f.root, discoveryDir: f.discoveryDir, signal: new AbortController().signal });
  const result = await collect(runInToolExecution(context, () => spawnAttestedCommand(process.execPath, f.args, { cwd: f.root, env: { ATOMIC_AGENT_TOOL_CHILD: "1" } })));
  expect(result.code).toBe(1); expect(result.stderr).toContain("Only the operator can import");
}, 45_000);
