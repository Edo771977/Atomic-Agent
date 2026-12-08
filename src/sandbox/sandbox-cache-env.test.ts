import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { ApprovalGate } from "../approval/approval-gate.js";
import { buildOsShellTool } from "../tools/os/shell/shell.js";
import { withSandboxCacheEnv } from "./sandbox-cache-env.js";
import { join, relative, isAbsolute, sep } from "node:path";
import { buildOsSandboxEnv, buildOsSandboxPolicy } from "./os-sandbox.js";
import { prepareSandboxGit } from "./sandbox-git.js";

const caches = {
  npm_config_cache: "npm", npm_config_devdir: "node-gyp",
  npm_config_cache_dir: "pnpm-cache",
  BUN_INSTALL_CACHE_DIR: "bun", PIP_CACHE_DIR: "pip", UV_CACHE_DIR: "uv", GOMODCACHE: "go-mod",
  GOCACHE: "go-build", CARGO_HOME: "cargo", GRADLE_USER_HOME: "gradle", XDG_CACHE_HOME: "xdg",
};
afterEach(() => vi.unstubAllEnvs());
const within = (root: string, path: string) => {
  const offset = relative(root, path);
  return !isAbsolute(offset) && offset !== ".." && !offset.startsWith(`..${sep}`);
};
describe("#1827 wave 2 cache environment", () => {
  it("respects local Yarn and pnpm cache configuration", () => {
    const project = mkdtempSync(join(tmpdir(), "project-cache-"));
    try {
      writeFileSync(join(project, ".yarnrc.yml"), "cacheFolder: ./.yarn/cache\nenableGlobalCache: false\n");
      writeFileSync(join(project, ".npmrc"), "store-dir=./.pnpm-store\n");
      const env = withSandboxCacheEnv({}, join(project, "temporary"));
      expect(env).not.toHaveProperty("YARN_CACHE_FOLDER");
      expect(env).not.toHaveProperty("npm_config_store_dir");
    } finally { rmSync(project, { recursive: true, force: true }); }
  });
  it.each(["GOMODCACHE", "CARGO_HOME", "GRADLE_USER_HOME"])("keeps explicit external %s without granting access", name => {
    const fixture = mkdtempSync(join(tmpdir(), "external-cache-"));
    try {
      const home = join(fixture, "home"), cache = join(fixture, "toolchain-cache");
      mkdirSync(home); mkdirSync(cache);
      const env = withSandboxCacheEnv({ [name]: cache }, join(fixture, "temp"), home);
      expect(env[name]).toBe(cache);
      const policy = buildOsSandboxPolicy({ workspaceRoots: [join(home, "project")], home, network: false, tmp: join(fixture, "scratch") });
      expect(policy.writableRoots.some(root => within(root, cache))).toBe(false);
      expect(withSandboxCacheEnv({ [name]: join(home, "cache") }, join(fixture, "temp"), home)[name]).not.toBe(join(home, "cache"));
    } finally { rmSync(fixture, { recursive: true, force: true }); }
  });
  it("keeps an explicit Maven repository outside the home", () => {
    const fixture = mkdtempSync(join(tmpdir(), "external-maven-"));
    try {
      const cache = join(fixture, "m2"); mkdirSync(cache);
      const options = "-Xmx512m -Dmaven.repo.local=" + cache;
      expect(withSandboxCacheEnv({ MAVEN_OPTS: options }, join(fixture, "temp"), join(fixture, "home")).MAVEN_OPTS).toBe(options);
    } finally { rmSync(fixture, { recursive: true, force: true }); }
  });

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
  it("leaves Maven default repository when the temporary path contains spaces", () => {
    const root = join(process.cwd(), "private cache");
    const env = withSandboxCacheEnv({}, root);
    expect(env.MAVEN_OPTS).toBeUndefined();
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

it("keeps the effective last explicit Maven repository outside the home", () => {
  const fixture = mkdtempSync(join(tmpdir(), "maven-option-order-"));
  try {
    const home = join(fixture, "home"), cache = join(fixture, "external");
    mkdirSync(cache);
    const options = `-Dmaven.repo.local=${join(home, "m2")} -Xmx512m -Dmaven.repo.local=${cache}`;
    expect(withSandboxCacheEnv({ MAVEN_OPTS: options }, join(fixture, "temp"), home).MAVEN_OPTS).toBe(options);
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});

describe("third correction: project and user cache settings", () => {
  it("injects no YARN_ variable for the Yarn 4 default project", () => {
    expect(Object.keys(buildOsSandboxEnv({})).filter(name => /^YARN_/i.test(name))).toEqual([]);
  });
  it.each([
    ["project", "cache", "npm_config_cache", "npm_config_cache_dir"],
    ["user", "cache", "npm_config_cache", "npm_config_cache_dir"],
    ["project", "cache-dir", "npm_config_cache_dir", "npm_config_cache"],
    ["user", "cache-dir", "npm_config_cache_dir", "npm_config_cache"],
  ] as const)("preserves %s .npmrc %s without injecting %s", (source, key, variable, other) => {
    const fixture = mkdtempSync(join(tmpdir(), "cache-config-"));
    const home = join(fixture, "home"), project = join(fixture, "project"), temp = join(fixture, "temporary");
    mkdirSync(home); mkdirSync(project);
    try {
      writeFileSync(join(source === "project" ? project : home, ".npmrc"), key + "=./offline-cache\n");
      const env = withSandboxCacheEnv({}, temp, home, project);
      expect(env).not.toHaveProperty(variable);
      expect(env[other]).toBeDefined();
    } finally { rmSync(fixture, { recursive: true, force: true }); }
  });
  it("uses the actual command cwd and the selected user npmrc in the environment builder", () => {
    const fixture = mkdtempSync(join(tmpdir(), "cache-builder-project-"));
    const project = join(fixture, "project"), user = join(fixture, "user.npmrc");
    mkdirSync(project);
    try {
      writeFileSync(join(project, ".npmrc"), "cache=./project-cache\n");
      writeFileSync(user, "cache-dir=./user-cache\n");
      const env = buildOsSandboxEnv({ npm_config_userconfig: user }, false, project);
      expect(env).not.toHaveProperty("npm_config_cache");
      expect(env).not.toHaveProperty("npm_config_cache_dir");
    } finally { rmSync(fixture, { recursive: true, force: true }); }
  });
});
