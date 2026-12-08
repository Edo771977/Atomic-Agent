import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { ApprovalGate } from "../approval/approval-gate.js";
import { buildOsShellTool } from "../tools/os/shell/shell.js";
import { withSandboxCacheEnv } from "./sandbox-cache-env.js";
import { join, relative, isAbsolute, sep } from "node:path";
import { buildOsSandboxEnv, buildOsSandboxPolicy } from "./os-sandbox.js";
import { prepareSandboxGit } from "./sandbox-git.js";

const caches = {
  npm_config_cache: "npm", npm_config_devdir: "node-gyp", npm_config_store_dir: "pnpm-store",
  npm_config_cache_dir: "pnpm-cache", YARN_CACHE_FOLDER: "yarn", YARN_GLOBAL_FOLDER: "yarn-berry",
  BUN_INSTALL_CACHE_DIR: "bun", PIP_CACHE_DIR: "pip", UV_CACHE_DIR: "uv", GOMODCACHE: "go-mod",
  GOCACHE: "go-build", CARGO_HOME: "cargo", GRADLE_USER_HOME: "gradle", XDG_CACHE_HOME: "xdg",
};
afterEach(() => vi.unstubAllEnvs());
const within = (root: string, path: string) => {
  const offset = relative(root, path);
  return !isAbsolute(offset) && offset !== ".." && !offset.startsWith(`..${sep}`);
};
describe("#1827 wave 2 cache environment", () => {
  it.each(Object.entries(caches))("redirects %s and removes mixed-case inherited aliases", (name, suffix) => {
    const env = buildOsSandboxEnv({ [name.toLowerCase()]: "SHARED_CACHE_SENTINEL", [name.toUpperCase()]: "SHARED_CACHE_SENTINEL" });
    const root = env.npm_config_cache!;
    const privateRoot = root.slice(0, -"npm".length);
    expect(env[name]).toBe(join(privateRoot, suffix));
    expect(Object.keys(env).filter(key => key.toLowerCase() === name.toLowerCase())).toEqual([name]);
    expect(Object.values(env)).not.toContain("SHARED_CACHE_SENTINEL");
  });
  it("keeps independent per-command roots and never grants a shared home cache", () => {
    const a = buildOsSandboxEnv({}), b = buildOsSandboxEnv({});
    expect(a.npm_config_cache).not.toBe(b.npm_config_cache);
    const home = join(process.cwd(), "fixture-owner");
    const policy = buildOsSandboxPolicy({ workspaceRoots: [join(home, "project")], home, network: false, tmp: join(home, "private-temp") });
    for (const cache of [".npm", ".cache", ".cargo", ".gradle", ".m2", "go"]) {
      expect(policy.writableRoots.some(root => within(root, join(home, cache)))).toBe(false);
    }
  });
  it("replaces Maven repository selection last while keeping unrelated options", () => {
    const env = buildOsSandboxEnv({ MAVEN_OPTS: "-Xmx512m -Dmaven.repo.local=SHARED_CACHE_SENTINEL", maven_opts: "-Xmx512m -Dmaven.repo.local=SHARED_CACHE_SENTINEL" });
    expect(Object.keys(env).filter(k => k.toUpperCase() === "MAVEN_OPTS")).toEqual(["MAVEN_OPTS"]);
    expect(env.MAVEN_OPTS).toMatch(/^-Xmx512m .* -Dmaven.repo.local=/);
    const tail = env.MAVEN_OPTS!.slice(env.MAVEN_OPTS!.lastIndexOf("-Dmaven.repo.local="));
    expect(tail).not.toContain("SHARED_CACHE_SENTINEL");
    expect(tail).toContain("m2");
  });
  it("quotes a Maven repository beneath a temporary path with spaces", () => {
    const root = join(process.cwd(), "private cache");
    const env = withSandboxCacheEnv({}, root);
    expect(env.MAVEN_OPTS).toBe(`-Dmaven.repo.local="${join(root, "m2")}"`);
  });
  it("preserves off-mode shell cache values through a real child process", async () => {
    const work = mkdtempSync(join(tmpdir(), "cache-off-child-"));
    vi.stubEnv("PIP_CACHE_DIR", "OFF_CACHE_SENTINEL");
    vi.stubEnv("MAVEN_OPTS", "-Xmx512m");
    const gate = new ApprovalGate({ emit: request => gate.resolve({ approvalId: request.approvalId, approved: true }) });
    try {
      const tool = buildOsShellTool({ approvals: gate, approvalRequired: true, sandbox: () => ({ mode: "off", network: false }) });
      const result = await tool.run({ cmd: process.execPath, args: ["-e", "console.log(process.env.PIP_CACHE_DIR); console.log(process.env.MAVEN_OPTS)"] },
        { workingDir: work, sessionId: "cache-off", stepIndex: 0, signal: new AbortController().signal });
      expect(result.status).toBe("ok");
      expect(result.summary).toContain("OFF_CACHE_SENTINEL");
      expect(result.summary).toContain("-Xmx512m");
      expect(result.summary).not.toContain("atomic-agent-tool-cache-");
    } finally { rmSync(work, { recursive: true, force: true }); }
  });
  it("preserves off-mode Git argv and environment exactly, without creating caches", () => {
    vi.stubEnv("ATOMIC_AGENT_SANDBOX", "off");
    const env = { NPM_CONFIG_CACHE: "SHARED_CACHE_SENTINEL", MAVEN_OPTS: "-Xmx512m", PATH: "fixture-path" };
    const launch = prepareSandboxGit(["status", "--short"], process.cwd(), env);
    expect(launch).toEqual({ command: "git", args: ["status", "--short"], env });
    expect(launch.env).toBe(env);
  });
});
