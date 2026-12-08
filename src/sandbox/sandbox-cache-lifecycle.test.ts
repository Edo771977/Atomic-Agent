import { afterEach, expect, it, vi } from "vitest";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as sandbox from "./os-sandbox.js";
import { withSandboxCacheEnv } from "./sandbox-cache-env.js";
import { markAgentToolChild } from "./command-env.js";
import { runCommand } from "./command-runner.js";
import { startCommandJob } from "./command-job.js";
import { createToolExecution, runInToolExecution } from "../approval/tool-execution-context.js";
import { ApprovalGate } from "../approval/approval-gate.js";
import { execFileSync } from "node:child_process";

const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); });
const fixture = () => { const root = mkdtempSync(join(tmpdir(), "atomic-cache-fixture-")); roots.push(root); return root; };

it("keeps Linux caches inside the disposable namespace and uses the same environment policy", async () => {
  const cwd = fixture();
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  let prepared: ReturnType<typeof sandbox.prepareOsSandboxEnv>;
  try { Object.defineProperty(process, "platform", { ...platform, value: "linux" }); prepared = sandbox.prepareOsSandboxEnv({ LD_PRELOAD: "/fixture.so", NODE_OPTIONS: "", HOME: cwd }, false, cwd); }
  finally { Object.defineProperty(process, "platform", platform); }
  expect(prepared.privateCache).toBeUndefined();
  expect(prepared.env.npm_config_cache!.startsWith(join("/tmp", "atomic-agent-tool-cache-"))).toBe(true);
  expect(prepared.env).not.toHaveProperty("LD_PRELOAD");
});

it("owns only a fresh private cache, preserving project and external user cache configuration", async () => {
  const cwd = fixture();
  const external = join(cwd, "User cache with spaces"); mkdirSync(external);
  writeFileSync(join(cwd, ".npmrc"), "cache=./project-cache\n");
  const { prepareOsSandboxEnv } = sandbox;
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  let prepared: ReturnType<typeof prepareOsSandboxEnv>;
  try { Object.defineProperty(process, "platform", { ...platform, value: "darwin" }); prepared = prepareOsSandboxEnv({ CARGO_HOME: external }, false, cwd); }
  finally { Object.defineProperty(process, "platform", platform); }
  expect(prepared.privateCache).toBeDefined();
  roots.push(prepared.privateCache!.path);
  expect(withSandboxCacheEnv({ CARGO_HOME: external }, prepared.privateCache!.path, join(cwd, "home"), cwd).CARGO_HOME).toBe(external);
  expect(prepared.env).not.toHaveProperty("npm_config_cache");
  expect(existsSync(prepared.privateCache!.path)).toBe(true);
  const { cleanupPrivateCache } = await import("./sandbox-private-cache.js");
  expect(cleanupPrivateCache(prepared.privateCache!)).toBe(true);
  expect(existsSync(prepared.privateCache!.path)).toBe(false);
  expect(existsSync(external)).toBe(true);
});

it("does not remove a replaced cache directory or follow a junction/symlink into another project", async () => {
  const { createPrivateCache, cleanupPrivateCache } = await import("./sandbox-private-cache.js");
  const cache = createPrivateCache(); roots.push(cache.path, cache.path + "-moved");
  const outside = fixture(); writeFileSync(join(outside, "keep"), "normal project");
  renameSync(cache.path, cache.path + "-moved");
  symlinkSync(outside, cache.path, process.platform === "win32" ? "junction" : "dir");
  expect(cleanupPrivateCache(cache)).toBe(false);
  expect(readFileSync(join(outside, "keep"), "utf8")).toBe("normal project");
  rmSync(cache.path); mkdirSync(cache.path);
  expect(cleanupPrivateCache(cache)).toBe(false);
  expect(existsSync(cache.path)).toBe(true);
  const ordinary = createPrivateCache(); roots.push(ordinary.path);
  symlinkSync(outside, join(ordinary.path, "linked-project"), process.platform === "win32" ? "junction" : "dir");
  expect(cleanupPrivateCache(ordinary)).toBe(true);
  expect(readFileSync(join(outside, "keep"), "utf8")).toBe("normal project");
});

it.skipIf(process.platform !== "win32")("accepts native cache leases through a non-C drive and a junction with spaces", async () => {
  const { createPrivateCache, cleanupPrivateCache } = await import("./sandbox-private-cache.js");
  const root = fixture();
  const drive = ["R:", "S:", "T:", "U:", "V:", "W:"].find(name => !existsSync(name + "\\"));
  expect(drive).toBeDefined();
  const link = join(root, "linked temporary directory"); symlinkSync(root, link, "junction");
  execFileSync("subst", [drive!, root]);
  try {
    vi.stubEnv("TEMP", drive! + "\\linked temporary directory");
    const lease = createPrivateCache(); roots.push(lease.path);
    expect(lease.path).toBe(realpathSync.native(lease.path));
    expect(cleanupPrivateCache(lease)).toBe(true);
  } finally { vi.unstubAllEnvs(); execFileSync("subst", [drive!, "/d"]); }
});

it.skipIf(process.platform !== "linux")("real runner removes an owned cache only after its detached descendant finishes using it", async () => {
  const root = fixture();
  const path = realpathSync.native(mkdtempSync(join(tmpdir(), "atomic-agent-tool-cache-"))); roots.push(path);
  const stat = lstatSync(path, { bigint: true });
  const privateCache = { path, dev: String(stat.dev), ino: String(stat.ino) };
  const done = join(root, "descendant-done");
  const program = `import os,time\nif os.fork(): os._exit(0)\nos.setsid()\nif os.fork(): os._exit(0)\ntime.sleep(.1)\nopen(${JSON.stringify(join(path, "used"))},'w').write('inert')\nopen(${JSON.stringify(done)},'w').write('complete')`;
  const context = createToolExecution({ approvals: new ApprovalGate({ emit: () => { throw Error("unexpected consent"); } }), sessionId: "cache-lifetime", tool: "os.shell.run", workdir: root, signal: new AbortController().signal, stateDir: root, discoveryDir: join(root, "records") });
  const job = runInToolExecution(context, () => startCommandJob("/usr/bin/python3", ["-I", "-c", program], { cwd: root, env: markAgentToolChild({}), privateCache }));
  expect((await job.exit).exitCode).toBe(0);
  expect(job.output().stderr).toBe("");
  expect(readFileSync(done, "utf8")).toBe("complete");
  expect(existsSync(path)).toBe(false);
  const { createPrivateCache } = await import("./sandbox-private-cache.js");
  const second = createPrivateCache(); roots.push(second.path);
  const result = await runInToolExecution(context, () => runCommand(process.execPath, ["-e", "process.exit(7)"], { cwd: root, env: markAgentToolChild({}), privateCache: second }));
  expect(result.exitCode, result.stderr).toBe(7);
  expect(existsSync(second.path)).toBe(false);
}, 30_000);

it.skipIf(process.platform !== "linux" || process.env.ATOMIC_AGENT_REQUIRE_BWRAP !== "1")("required Bubblewrap destroys its private cache and preserves the same named host directory", async () => {
  const root = fixture();
  const prepared = sandbox.prepareOsSandboxEnv({}, false, root);
  const cache = prepared.env.PIP_CACHE_DIR!;
  mkdirSync(cache, { recursive: true }); roots.push(dirname(cache));
  writeFileSync(join(cache, "host-only"), "preserve host");
  const code = `const fs=require('node:fs');const p=process.env.PIP_CACHE_DIR;if(fs.existsSync(p+'/host-only'))throw Error('host cache exposed');fs.mkdirSync(p,{recursive:true});fs.writeFileSync(p+'/private-only','inert');fs.writeFileSync(process.argv[1],'normal project write');console.log('private cache used')`;
  const wrapped = sandbox.wrapWithOsSandbox(process.execPath, ["-e", code, join(root, "accepted")], sandbox.buildOsSandboxPolicy({ workspaceRoots: [root], network: false }), { cwd: root });
  if (!wrapped.ok) throw new Error(`Required Bubblewrap unavailable: ${wrapped.reason}`);
  const result = await runCommand(wrapped.command, wrapped.args, { cwd: root, env: markAgentToolChild(prepared.env), fd3Input: wrapped.fd3Input });
  expect(result.exitCode, result.stderr).toBe(0);
  expect(result.stdout).toContain("private cache used");
  expect(readFileSync(join(root, "accepted"), "utf8")).toBe("normal project write");
  expect(readFileSync(join(cache, "host-only"), "utf8")).toBe("preserve host");
  expect(existsSync(join(cache, "private-only"))).toBe(false);
}, 60_000);
