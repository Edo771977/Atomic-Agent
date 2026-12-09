import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sandbox from "./os-sandbox.js";
import * as jobs from "./command-job.js";
import * as attested from "./spawn-attested-command.js";
import { cleanupPrivateCache, type PrivateCacheLease } from "./sandbox-private-cache.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import { buildOsShellTool } from "../tools/os/shell/shell.js";
import { spawnVerifyProcess } from "../tools/verify/spawn-verify-process.js";

const roots: string[] = [];
const leases: PrivateCacheLease[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); leases.splice(0).forEach(cleanupPrivateCache); roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); });

it("shell, verify and Git carry the same owned cache policy with effective nested cwd; off mode carries none", async () => {
  const root = mkdtempSync(join(tmpdir(), "sandbox dispatch with spaces ")); roots.push(root);
  const cwd = join(root, "nested project"); mkdirSync(cwd);
  writeFileSync(join(cwd, ".npmrc"), "cache=./project-cache\n");
  vi.stubEnv("ATOMIC_AGENT_SANDBOX", "workspace");
  vi.stubEnv("npm_config_cache", undefined); vi.stubEnv("NPM_CONFIG_CACHE", undefined);
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  const gate = new ApprovalGate({ level: 5, emit: request => gate.resolve({ approvalId: request.approvalId, approved: true }) });
  const sentinel = new Error("inert dispatch captured");
  vi.spyOn(sandbox, "wrapWithOsSandbox").mockImplementation((command, args) => ({ ok: true, command, args: [...args] }));
  const captured: { env?: NodeJS.ProcessEnv; privateCache?: PrivateCacheLease }[] = [];
  const capture = (_command: string, _args: string[], options: { env?: NodeJS.ProcessEnv; privateCache?: PrivateCacheLease }): never => {
    captured.push(options); if (options.privateCache) leases.push(options.privateCache); throw sentinel;
  };
  vi.spyOn(jobs, "startCommandJob").mockImplementation(capture);
  vi.spyOn(attested, "spawnAttestedCommand").mockImplementation(capture);
  try {
    // Simulate only the Darwin lease selection. No platform backend is claimed.
    Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
    const tool = buildOsShellTool({ approvals: gate, approvalRequired: true, sandbox: () => ({ mode: "workspace", network: false }) });
    await expect(tool.run({ cmd: "echo", args: ["inert"], cwd }, { workingDir: root, sessionId: "cache-policy", stepIndex: 0, signal: new AbortController().signal })).rejects.toBe(sentinel);
    expect(() => spawnVerifyProcess("echo", ["inert"], { cwd, workspaceRoot: root, network: false, timeoutMs: 1000 })).toThrow(sentinel);
    const { prepareSandboxGit } = await import("./sandbox-git.js");
    const git = prepareSandboxGit(["status"], cwd, {}); captured.push(git); leases.push(git.privateCache!);
    expect(captured).toHaveLength(3);
    for (const options of captured) {
      expect(options.privateCache).toBeDefined();
      expect(existsSync(options.privateCache!.path)).toBe(true);
      expect(options.env!.PIP_CACHE_DIR).toBe(join(options.privateCache!.path, "pip"));
      expect(options.env).not.toHaveProperty("npm_config_cache");
    }
    expect(new Set(leases.map(lease => lease.path)).size).toBe(3);
    vi.stubEnv("ATOMIC_AGENT_SANDBOX", "off");
    expect(() => spawnVerifyProcess("echo", ["inert"], { cwd, workspaceRoot: root, network: false, timeoutMs: 1000 })).toThrow(sentinel);
    expect(captured.at(-1)!.privateCache).toBeUndefined();
    expect(prepareSandboxGit(["status"], cwd, {})).not.toHaveProperty("privateCache");
  } finally { Object.defineProperty(process, "platform", platform); }
});
