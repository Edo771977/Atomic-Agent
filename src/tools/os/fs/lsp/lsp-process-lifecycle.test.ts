import { execFileSync } from "node:child_process";
vi.mock("./lsp-read-isolation.js", async original => ({ ...await original<typeof import("./lsp-read-isolation.js")>(), collectLspRuntimeReadPaths: (binary: string) => [binary, ...(fixture.runtimePath ? [fixture.runtimePath] : [])] }));
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { existsSync, symlinkSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../../../approval/approval-gate.js";
import { mergePolicySources } from "../../../../policy/policy-loader.js";
import { parsePolicyFile } from "../../../../policy/policy-schema.js";

const fixture = vi.hoisted(() => ({ platform: "linux", policy: undefined as unknown, wrapOk: true, runtimePath: "" }));
vi.mock("node:os", async original => ({ ...await original<typeof import("node:os")>(), platform: () => fixture.platform }));
vi.mock("../../../../policy/policy-active.js", () => ({ activePolicy: () => fixture.policy }));
vi.mock("../../../../sandbox/os-sandbox.js", async original => ({ ...await original<typeof import("../../../../sandbox/os-sandbox.js")>(),
  wrapWithOsSandbox: vi.fn((command, args) => fixture.wrapOk ? { ok: true, command, args } : { ok: false, reason: "backend unavailable" }) }));
vi.mock("../../../../sandbox/spawn-attested-command.js", () => ({ spawnAttestedCommand: vi.fn() }));
vi.mock("../../../../sandbox/command-job.js", () => ({ signalCommandProcessGroup: vi.fn() }));
const { startIsolatedLspProcess } = await import("./lsp-process-lifecycle.js");
const { spawnAttestedCommand } = await import("../../../../sandbox/spawn-attested-command.js");
const { signalCommandProcessGroup } = await import("../../../../sandbox/command-job.js");
const { wrapWithOsSandbox } = await import("../../../../sandbox/os-sandbox.js");
let dir: string, binary: string;
let child: EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; pid: number; unref: ReturnType<typeof vi.fn> };
beforeEach(() => {
  vi.clearAllMocks(); fixture.platform = "linux"; fixture.wrapOk = true; fixture.runtimePath = "";
  fixture.policy = mergePolicySources([]);
  dir = mkdtempSync(join(tmpdir(), "lsp-lifecycle-")); binary = join(dir, "server-fixture"); writeFileSync(binary, "inert binary fixture");
  child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 12345, unref: vi.fn() });
  vi.mocked(spawnAttestedCommand).mockImplementation(() => { queueMicrotask(() => child.emit("spawn")); return child as never; });
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
function start(extra: { signal?: AbortSignal; onApproval?: (request: ApprovalRequest) => void; worker?: boolean; args?: string[] } = {}) {
  const approvals = new ApprovalGate({ level: 5, emit: request => {
    extra.onApproval?.(request);
    approvals.resolve({ approvalId: request.approvalId, approved: true });
  } });
  if (extra.worker) approvals.setSessionPolicy("lsp-owner", { onPrompt: "refuse", reason: "no presenter" });
  return startIsolatedLspProcess({ binary, args: extra.args ?? ["--stdio"], rootDir: dir, sessionId: "lsp-owner", approvals,
    signal: extra.signal ?? new AbortController().signal });
}
const deny = () => mergePolicySources([{ status: { kind: "system", location: "fixture", state: "loaded" }, file: parsePolicyFile({ rules: [{ action: "shell", resource: "*", effect: "deny" }] }) }]);
it("requires owner death supervision without a process exit listener per handle", async () => {
  const before = process.listenerCount("exit");
  const handle = await start();
  try {
    expect(vi.mocked(spawnAttestedCommand).mock.calls[0]![2]).toMatchObject({ killOnOwnerExit: true });
    expect(process.listenerCount("exit")).toBe(before);
  } finally { handle.stop(); }
});
it("requires an explicit binary decision even at level 5 and strips secrets/loader hooks", async () => {
  vi.stubEnv("OPENAI_API_KEY", "LSP_PRIVATE_KEY_SENTINEL"); vi.stubEnv("NODE_OPTIONS", "--require unsafe");
  vi.stubEnv("PYTHONPATH", "unsafe"); vi.stubEnv("LD_PRELOAD", "unsafe");
  const onApproval = vi.fn();
  const handle = await start({ onApproval });
  expect(onApproval).toHaveBeenCalledOnce();
  expect(onApproval.mock.calls[0]![0]).toMatchObject({ tool: "os.code.lsp.start", oneShot: true });
  expect(spawnAttestedCommand).toHaveBeenCalledOnce();
  const env = vi.mocked(spawnAttestedCommand).mock.calls[0]![2].env!;
  for (const name of ["OPENAI_API_KEY", "NODE_OPTIONS", "PYTHONPATH", "LD_PRELOAD"]) expect(env[name]).toBeUndefined();
  expect(env.ATOMIC_AGENT_TOOL_CHILD).toBe("1");
  handle.stop();
});
it("requires confinement with network false even when global sandbox is off", async () => {
  vi.stubEnv("ATOMIC_AGENT_SANDBOX", "off");
  const handle = await start();
  expect(vi.mocked(wrapWithOsSandbox).mock.calls[0]![2]).toMatchObject({ network: false });
  handle.stop();
});
it.each(["win32", "darwin"])("refuses unsupported closed-network confinement on %s", async platform => {
  fixture.platform = platform;
  await expect(start()).rejects.toThrow(/closed.network|confinement/i);
  expect(spawnAttestedCommand).not.toHaveBeenCalled();
});
it("never falls back to an unconfined spawn when the backend refuses", async () => {
  fixture.wrapOk = false;
  await expect(start()).rejects.toThrow(/backend unavailable/);
  expect(spawnAttestedCommand).not.toHaveBeenCalled();
});
it("B1 deny refuses before consent and spawn", async () => {
  fixture.policy = deny(); const onApproval = vi.fn();
  await expect(start({ onApproval })).rejects.toThrow();
  expect(onApproval).not.toHaveBeenCalled(); expect(spawnAttestedCommand).not.toHaveBeenCalled();
});
it("rechecks B1 and binary identity after the approval await", async () => {
  await expect(start({ onApproval: () => { fixture.policy = deny(); } })).rejects.toThrow();
  expect(spawnAttestedCommand).not.toHaveBeenCalled();
  fixture.policy = mergePolicySources([]);
  await expect(start({ onApproval: () => writeFileSync(binary, "changed fixture binary") })).rejects.toThrow(/changed/i);
  expect(spawnAttestedCommand).not.toHaveBeenCalled();
});
it("unavailable approval and cancellation before/during consent start no child", async () => {
  await expect(start({ worker: true })).rejects.toThrow();
  await expect(start({ signal: AbortSignal.abort() })).rejects.toThrow();
  const controller = new AbortController();
  await expect(start({ signal: controller.signal, onApproval: () => controller.abort() })).rejects.toThrow();
  expect(spawnAttestedCommand).not.toHaveBeenCalled();
});
it("snapshots argv before consent and cleans the process group and listeners on cancel", async () => {
  const before = process.listenerCount("exit"); const controller = new AbortController(); const args = ["--stdio"];
  const handle = await start({ args, signal: controller.signal, onApproval: () => args.push("--changed") });
  expect(vi.mocked(wrapWithOsSandbox).mock.calls[0]![1]).toEqual(["--stdio"]);
  controller.abort(); handle.stop();
  expect(signalCommandProcessGroup).toHaveBeenCalledExactlyOnceWith(child, "SIGKILL");
  expect(child.stdin.destroyed && child.stdout.destroyed && child.stderr.destroyed).toBe(true);
  expect(process.listenerCount("exit")).toBe(before);
});
it("spawn failure rejects and leaves no process exit listener", async () => {
  const before = process.listenerCount("exit");
  vi.mocked(spawnAttestedCommand).mockImplementation(() => { queueMicrotask(() => child.emit("error", Error("fixture start failure"))); return child as never; });
  await expect(start()).rejects.toThrow(/start failure/);
  expect(process.listenerCount("exit")).toBe(before);
});

it("preserves npmrc cache settings from the LSP project root", async () => {
  writeFileSync(join(dir, ".npmrc"), "cache=./offline-cache\ncache-dir=./offline-pnpm-cache\n");
  vi.stubEnv("npm_config_cache", undefined); vi.stubEnv("NPM_CONFIG_CACHE", undefined);
  vi.stubEnv("npm_config_cache_dir", undefined); vi.stubEnv("NPM_CONFIG_CACHE_DIR", undefined);
  const handle = await start();
  try {
    const env = vi.mocked(spawnAttestedCommand).mock.calls[0]![2].env!;
    expect(env).not.toHaveProperty("npm_config_cache");
    expect(env).not.toHaveProperty("npm_config_cache_dir");
  } finally { handle.stop(); }
});

it("strips Java options, language search paths, startup files and exported shell functions", async () => {
  const names = ["JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "PERL5LIB", "RUBYLIB", "PYTHONSTARTUP", "BASH_FUNC_fixture%%"];
  for (const name of names) vi.stubEnv(name, "INERT_STARTUP_SENTINEL");
  const handle = await start();
  try {
    const env = vi.mocked(spawnAttestedCommand).mock.calls[0]![2].env!;
    for (const name of names) expect(env[name], name).toBeUndefined();
  } finally { handle.stop(); }
});

it.each([0, 1])("reports immediate server exit %s instead of returning a started handle", async code => {
  const before = process.listenerCount("exit");
  vi.mocked(spawnAttestedCommand).mockImplementation(() => {
    queueMicrotask(() => { child.emit("spawn"); setTimeout(() => child.emit("exit", code, null), 0); });
    return child as never;
  });
  const outcome = await start().then(() => "started handle", error => String(error));
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(outcome).toMatch(new RegExp("exited.*" + code));
  expect(process.listenerCount("exit")).toBe(before);
  expect(child.stdin.destroyed && child.stdout.destroyed && child.stderr.destroyed).toBe(true);
});

it("keeps a denied LSP launch binding with smart approval enabled and a low reviewer", async () => {
  const requests: ApprovalRequest[] = [], review = vi.fn(async () => ({ risk: "low" as const, reason: "inert fixture" }));
  const approvals = new ApprovalGate({ level: 5, emit: request => { requests.push(request); approvals.resolve({ approvalId: request.approvalId, approved: false }); } });
  approvals.setRiskReviewer({ enabled: () => true, review });
  const input = { binary, args: ["--stdio"], rootDir: dir, sessionId: "lsp-denied-owner", approvals, signal: new AbortController().signal };
  await expect(startIsolatedLspProcess(input)).rejects.toThrow();
  await expect(startIsolatedLspProcess(input)).rejects.toThrow();
  expect(requests).toHaveLength(1); expect(review).not.toHaveBeenCalled(); expect(spawnAttestedCommand).not.toHaveBeenCalled();
});

it("refuses a runtime file replaced during approval and accepts a fresh ordinary launch", async () => {
  fixture.runtimePath = join(dir, "runtime library with spaces"); writeFileSync(fixture.runtimePath, "initial runtime");
  await expect(start({ onApproval: () => writeFileSync(fixture.runtimePath, "changed runtime content") })).rejects.toThrow("toolchain changed during approval");
  expect(spawnAttestedCommand).not.toHaveBeenCalled();
  const handle = await start(); handle.stop(); expect(spawnAttestedCommand).toHaveBeenCalledOnce();
});

it.runIf(process.platform === "win32")("accepts native Windows project aliases, short paths and another drive", async () => {
  const launch = async (rootDir: string, executable: string) => {
    const approvals = new ApprovalGate({ level: 5, emit: request => approvals.resolve({ approvalId: request.approvalId, approved: true }) });
    const handle = await startIsolatedLspProcess({ rootDir, binary: executable, args: ["--stdio"], sessionId: "native-path-fixture", approvals, signal: new AbortController().signal }); handle.stop();
  };
  const alias = dir + " internal alias"; symlinkSync(dir, alias, "junction");
  try { await launch(alias, join(alias, "server-fixture")); } finally { rmSync(alias); }
  const vbs = join(dir, "short-path.vbs"); writeFileSync(vbs, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
  const short = execFileSync("cscript.exe", ["//Nologo", vbs, dir], { encoding: "utf8", windowsHide: true }).trim(); expect(short).toContain("~");
  await launch(short, join(short, "server-fixture"));
  const drive = ["X:", "Y:", "Z:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined();
  execFileSync("subst", [drive!, dirname(dir)], { windowsHide: true });
  try { const mapped = join(drive! + "\\", basename(dir)); await launch(mapped, join(mapped, "server-fixture")); }
  finally { execFileSync("subst", [drive!, "/d"], { windowsHide: true }); }
});
