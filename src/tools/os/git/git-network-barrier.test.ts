import { installPolicy } from "../../../policy/policy-active.js";
import { buildOsGitCheckoutTool } from "./git-checkout.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { runCommand } from "../../../sandbox/command-runner.js";
import { buildOsGitFetchTool } from "./git-fetch.js";
import { buildOsGitPullTool } from "./git-pull.js";
import { buildOsGitPushTool } from "./git-push.js";
import { buildOsGitCloneTool } from "./git-clone.js";
import { makeApprovingGate, makeCtx, runGitRaw } from "./test-helpers.js";
import { runGit } from "./git-runner.js";
import { ToolRegistry } from "../../tool-registry.js";
import { confineReads } from "../../read-scope/index.js";
import * as scratchPaths from "../../read-scope/scratch-paths.js";
import { makeDenyingGate } from "./test-helpers.js";

const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const posix = (path: string) => path.replaceAll("\\", "/");
const quote = (path: string) => "'" + posix(path).replaceAll("'", "'\\''") + "'";
function options() { return { approvals: makeApprovingGate(), approvalRequired: true, isRemoteSyncEnabled: () => true, env: {}, urlDataGuard: "off" as const }; }
function tool(verb: string, config = options()) {
  return verb === "push" ? buildOsGitPushTool(config) : verb === "pull" ? buildOsGitPullTool(config) : verb === "clone" ? buildOsGitCloneTool(config) : buildOsGitFetchTool(config);
}
async function fixture() {
  const root = mkdtempSync(join(tmpdir(), "git-network-barrier-")); roots.push(root);
  const work = join(root, "work"), bare = join(root, "remote.git"), marker = join(root, "sentinel"), trace = join(root, "trace");
  mkdirSync(work); writeFileSync(join(root, "global"), "");
  vi.stubEnv("GIT_CONFIG_GLOBAL", join(root, "global")); vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  for (const key of ["GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_ALLOW_PROTOCOL", "GIT_PROXY_COMMAND", "GIT_SSH_COMMAND", "GIT_SSH", "GIT_TRACE"]) vi.stubEnv(key, undefined);
  await runGitRaw(work, ["init", "-q", "--initial-branch=main"]);
  await runGitRaw(work, ["config", "user.name", "Inert Fixture"]);
  await runGitRaw(work, ["config", "user.email", "fixture@invalid.test"]);
  writeFileSync(join(work, "a"), "seed\n"); await runGitRaw(work, ["add", "."]); await runGitRaw(work, ["-c", "commit.gpgsign=false", "commit", "-qm", "seed"]);
  await runGitRaw(root, ["init", "--bare", "-q", "--initial-branch=main", bare]);
  await runGitRaw(work, ["remote", "add", "origin", bare]);
  await runGitRaw(work, ["push", "--receive-pack=git-receive-pack", "-q", "origin", "main"]);
  const script = join(root, "sentinel.sh");
  writeFileSync(script, `#!/bin/sh\nprintf sentinel > ${quote(marker)}\nexit 9\n`);
  return { root, work, bare, marker, trace, script, sentinel: `sh ${quote(script)}` };
}

describe("round 3.1: command-line pack programs with real Git", () => {
  it.each(["fetch", "pull", "push"].flatMap(verb => ["case", "include", "includeIf", "dot"].map(kind => ({ verb, kind }))))("$verb overrides $kind config at transfer", async ({ verb, kind }) => {
    const f = await fixture(), remote = kind === "dot" ? "dotted.remote" : "origin";
    if (remote !== "origin") await runGitRaw(f.work, ["remote", "add", remote, f.bare]);
    const property = verb === "push" ? "receivepack" : "uploadpack";
    const key = kind === "case" ? `REMOTE.${remote}.${property.toUpperCase()}` : `remote.${remote}.${property}`;
    if (kind === "include" || kind === "includeIf") {
      const included = join(f.root, "included");
      await runGitRaw(f.work, ["config", "--file", included, key, f.sentinel]);
      const gitDir = (await runGitRaw(f.work, ["rev-parse", "--absolute-git-dir"])).stdout.trim();
      await runGitRaw(f.work, ["config", kind === "include" ? "include.path" : `includeIf.gitdir/i:${posix(gitDir)}.path`, included]);
    } else await runGitRaw(f.work, ["config", key, f.sentinel]);
    // Positive control: the configured program really runs without our barrier.
    await runCommand("git", [verb, remote, "main"], { cwd: f.work, env: process.env, timeoutMs: 5000 });
    expect(existsSync(f.marker), "inert override control must execute").toBe(true);
    rmSync(f.marker); vi.stubEnv("GIT_TRACE", f.trace);
    const actual = await tool(verb).run({ remote, branch: "main", setUpstream: false }, makeCtx(f.work));
    expect(actual.status).toBe("ok"); expect(existsSync(f.marker)).toBe(false);
    const trace = readFileSync(f.trace, "utf8");
    expect(trace).toContain(verb === "push" ? "--receive-pack=git-receive-pack" : "--upload-pack=git-upload-pack");
    expect(trace).not.toContain(`remote.${remote}.${property}=git-`);
  });
});

describe("round 3.8: empty helpers and case-sensitive Git schemes", () => {
  it.each(["fetch", "pull", "push", "clone"])("%s rejects an empty helper before approval", async verb => {
    const f = await fixture(); installHelper(f, "");
    await runCommand("git", ["fetch", "::repo"], { cwd: f.work, env: process.env, timeoutMs: 5000 });
    expect(existsSync(f.marker), "empty helper control").toBe(true); rmSync(f.marker);
    const config = options(), ask = vi.spyOn(config.approvals, "request");
    await expect(tool(verb, config).run({ remote: "::repo", url: "::repo", dest: join(f.work, "cloned"), branch: "main", setUpstream: false }, makeCtx(f.work))).rejects.toThrow(/refused Git transport/);
    expect(ask).not.toHaveBeenCalled(); expect(existsSync(f.marker)).toBe(false);
  });

  it.each(["HTTPS", "HtTp"].flatMap(scheme => ["fetch", "pull", "push", "clone"].map(verb => ({ scheme, verb }))))("$verb refuses $scheme rather than claiming a lowercase transport", async ({ scheme, verb }) => {
    const f = await fixture(); installHelper(f, scheme); installHelper(f, scheme.toLowerCase());
    const url = `${scheme}://127.0.0.1:1/repo`;
    await runCommand("git", ["fetch", url], { cwd: f.work, env: process.env, timeoutMs: 5000 });
    expect(existsSync(f.marker), "real scheme/helper control").toBe(true); rmSync(f.marker);
    const config = options(), ask = vi.spyOn(config.approvals, "request");
    await expect(tool(verb, config).run({ remote: url, url, dest: join(f.work, "cloned"), branch: "main", setUpstream: false }, makeCtx(f.work))).rejects.toThrow(/refused Git transport/);
    expect(ask).not.toHaveBeenCalled(); expect(existsSync(f.marker)).toBe(false);
  });
});

describe("round 3.7: literal push branches", () => {
  it.each(["*", ":", "main:other", "HEAD", "bad..name", "@{-1}"])("refuses %j without approval or ref changes", async branch => {
    const f = await fixture(); await runGitRaw(f.work, ["branch", "side"]);
    const before = (await runGitRaw(f.bare, ["for-each-ref", "--format=%(refname) %(objectname)"])).stdout;
    const config = options(), ask = vi.spyOn(config.approvals, "request");
    const message = await buildOsGitPushTool(config).run({ branch, setUpstream: false }, makeCtx(f.work)).then(value => value.summary, (error: Error) => error.message);
    expect((await runGitRaw(f.bare, ["for-each-ref", "--format=%(refname) %(objectname)"])).stdout).toBe(before);
    expect(message).toContain("`branch`"); expect(ask).not.toHaveBeenCalled();
  });

  it("validates a legitimate nested branch with real check-ref-format before push", async () => {
    const f = await fixture(); await runGitRaw(f.work, ["branch", "topic/nested"]); vi.stubEnv("GIT_TRACE", f.trace);
    expect((await tool("push").run({ branch: "topic/nested", setUpstream: false }, makeCtx(f.work))).status).toBe("ok");
    expect(readFileSync(f.trace, "utf8")).toContain("check-ref-format --branch topic/nested");
    expect((await runGitRaw(f.bare, ["show-ref", "--verify", "refs/heads/topic/nested"])).exitCode).toBe(0);
  });
});

describe("round 3.6: destination display follows the real transport", () => {
  it("push hides URL userinfo in its approval preview", async () => {
    const f = await fixture();
    await runGitRaw(f.work, ["config", "remote.origin.pushurl", "https://user:secret@127.0.0.1:1/repo"]);
    const config = { ...options(), env: process.env }, prompts: string[] = [];
    const request = config.approvals.request.bind(config.approvals);
    vi.spyOn(config.approvals, "request").mockImplementation((prompt, signal) => { prompts.push(prompt.preview ?? ""); return request(prompt, signal); });
    await buildOsGitPushTool(config).run({ branch: "main", setUpstream: false }, makeCtx(f.work)).catch(() => undefined);
    expect(prompts.join("\n")).toContain("https://127.0.0.1:1/repo");
    expect(prompts.join("\n")).not.toContain("secret"); expect(prompts.join("\n")).not.toContain("user:");
  });

  it.each(["fetch", "pull", "push"])("%s shows the scp username that real SSH receives", async verb => {
    const f = await fixture(), ssh = join(f.root, "ssh-transport");
    writeFileSync(ssh, `#!/bin/sh\nfor arg do [ "$arg" = -G ] && exit 0; done\nprintf '%s\\n' "$@" > ${quote(f.marker)}\nexec ${verb === "push" ? "git-receive-pack" : "git-upload-pack"} ${quote(f.bare)}\n`); chmodSync(ssh, 0o755);
    vi.stubEnv("GIT_SSH_COMMAND", `sh ${quote(ssh)}`);
    const url = `fixture-user@127.0.0.1:${posix(f.bare)}`; await runGitRaw(f.work, ["remote", "set-url", "origin", url]);
    const config = { ...options(), env: process.env }, prompts: string[] = [];
    const request = config.approvals.request.bind(config.approvals);
    vi.spyOn(config.approvals, "request").mockImplementation((prompt, signal) => { prompts.push(prompt.preview ?? ""); return request(prompt, signal); });
    const selected = verb === "push" ? buildOsGitPushTool(config) : verb === "pull" ? buildOsGitPullTool(config) : buildOsGitFetchTool(config);
    const actual = await selected.run({ branch: "main", setUpstream: false }, makeCtx(f.work));
    expect(actual.status).toBe("ok"); expect(readFileSync(f.marker, "utf8")).toContain("fixture-user@127.0.0.1");
    expect(prompts.join("\n")).toContain(url);
  });
});

function confined(verb: string) {
  vi.spyOn(scratchPaths, "scratchDirs").mockReturnValue([]);
  const registry = new ToolRegistry(), selected = tool(verb); registry.register(selected);
  confineReads(registry, { grantedDirs: () => [], readScope: () => "working-dir", approvals: { approvals: makeDenyingGate(), approvalRequired: true } });
  return { registry, selected };
}

describe("round 3.5: physical local Git sources", () => {
  it.each(["path", "gitfile"])("keeps symlink/.. semantics for a relative %s", async kind => {
    const f = await fixture(), privateRoot = join(f.root, "private"), alias = join(f.work, "alias.git");
    mkdirSync(join(privateRoot, "deep"), { recursive: true }); mkdirSync(alias);
    await runGitRaw(f.work, ["clone", "--bare", "-q", f.bare, join(privateRoot, "source")]);
    await runGitRaw(f.work, ["clone", "--bare", "-q", f.bare, join(f.work, "source")]);
    symlinkSync(process.platform === "win32" ? join(privateRoot, "deep") : relative(f.work, join(privateRoot, "deep")), join(f.work, "link"), process.platform === "win32" ? "junction" : "dir");
    writeFileSync(join(alias, ".git"), "gitdir: ../link/../source\n");
    const remote = kind === "path" ? "link/../source" : "alias.git";
    expect((await runGitRaw(f.work, ["ls-remote", remote, "HEAD"])).stdout).toContain("HEAD");
    const { registry, selected } = confined("fetch");
    const refused = await registry.invoke(selected.name, { remote }, makeCtx(f.work)).then(value => value.status === "error", () => true);
    expect(refused).toBe(true);
  });
  it.each(["fetch", "pull", "clone"].flatMap(verb => ["link", "gitfile", "gitfile-link"].flatMap(kind => ["explicit", "configured"].map(mode => ({ verb, kind, mode })))))("$verb rejects $mode $kind escaping the read scope", async ({ verb, kind, mode }) => {
    const f = await fixture(), alias = join(f.work, "alias.git");
    const link = join(f.work, "link.git");
    if (kind !== "gitfile") symlinkSync(process.platform === "win32" ? f.bare : relative(f.work, f.bare), link, process.platform === "win32" ? "junction" : "dir");
    if (kind === "link") {
      symlinkSync(process.platform === "win32" ? f.bare : relative(f.work, f.bare), alias, process.platform === "win32" ? "junction" : "dir");
    } else { mkdirSync(alias); writeFileSync(join(alias, ".git"), `gitdir: ${posix(relative(alias, kind === "gitfile-link" ? link : f.bare))}\n`); }
    const source = relative(f.work, alias);
    expect((await runGitRaw(f.work, ["ls-remote", source, "HEAD"])).stdout).toContain("HEAD");
    if (mode === "configured") await runGitRaw(f.work, ["remote", "set-url", "origin", source]);
    if (mode === "configured" && verb === "clone") await runGitRaw(f.work, ["config", `url.${posix(alias)}.insteadOf`, "scope-source:"]);
    const { registry, selected } = confined(verb); vi.stubEnv("GIT_TRACE", f.trace);
    const args = verb === "clone" ? { url: mode === "configured" ? "scope-source:" : source, dest: join(f.work, "cloned") } : { remote: mode === "configured" ? "origin" : source, branch: "main" };
    const refused = await registry.invoke(selected.name, args, makeCtx(f.work)).then(value => value.status === "error", () => true);
    expect(refused).toBe(true);
    const trace = existsSync(f.trace) ? readFileSync(f.trace, "utf8") : "";
    expect(trace).not.toMatch(/built-in: git (?:-c \S+ )*(?:fetch|pull|clone) /);
  });

  it.each(["fetch", "pull", "clone"])("%s still transfers an in-scope local repository", async verb => {
    const f = await fixture(), inside = join(f.work, "inside.git"); await runGitRaw(f.work, ["clone", "--bare", "-q", f.bare, inside]);
    await runGitRaw(f.work, ["remote", "set-url", "origin", inside]);
    const { registry, selected } = confined(verb);
    const actual = await registry.invoke(selected.name, { remote: "origin", branch: "main", url: inside, dest: join(f.work, "cloned") }, makeCtx(f.work));
    expect(actual.status).toBe("ok");
  });
});

describe("round 3.4: SSH, recursion and proxy controls", () => {
  it("push uses batch SSH instead of an operator GIT_SSH executable", async () => {
    const f = await fixture();
    const ssh = join(f.root, "ssh-inert");
    writeFileSync(ssh, `#!/bin/sh\nfor arg do [ "$arg" = -G ] && exit 0; done\nprintf ssh > ${quote(f.marker)}\nexec git-receive-pack ${quote(f.bare)}\n`); chmodSync(ssh, 0o755);
    vi.stubEnv("GIT_SSH", ssh);
    await runGitRaw(f.work, ["remote", "set-url", "origin", "ssh://127.0.0.1:1/repo"]);
    await runGitRaw(f.work, ["push", "origin", "main"]);
    expect(existsSync(f.marker)).toBe(true); rmSync(f.marker); vi.stubEnv("GIT_TRACE", f.trace);
    await tool("push").run({ branch: "main", setUpstream: false }, makeCtx(f.work)).catch(() => undefined);
    expect(existsSync(f.marker)).toBe(false);
    expect(readFileSync(f.trace, "utf8")).toContain("ssh -o BatchMode=yes");
  });

  it("empty GIT_PROXY_COMMAND neutralizes core.gitProxy in real Git", async () => {
    const f = await fixture(); chmodSync(f.script, 0o755); await runGitRaw(f.work, ["config", "core.gitProxy", posix(f.script)]);
    const args = ["fetch", "git://127.0.0.1:1/repo"];
    await runCommand("git", args, { cwd: f.work, env: process.env, timeoutMs: 5000 });
    expect(existsSync(f.marker), "configured proxy control").toBe(true); rmSync(f.marker);
    const actual = await runGit({ args, workingDir: f.work, env: { GIT_PROXY_COMMAND: posix(f.script) }, signal: new AbortController().signal, timeoutMs: 5000 });
    expect(actual.exitCode).not.toBe(0); expect(existsSync(f.marker)).toBe(false);
    expect(actual.stderr).toMatch(/connect|refused/i);
  });

  it.each([{ verb: "fetch", specific: false }, { verb: "push", specific: false }, { verb: "fetch", specific: true }])("$verb disables repository submodule recursion, specific=$specific", async ({ verb, specific }) => {
    const f = await fixture(); vi.stubEnv("GIT_ALLOW_PROTOCOL", "file");
    const subbare = join(f.root, "sub.git"), seed = join(f.root, "sub-seed");
    await runGitRaw(f.root, ["init", "--bare", "-q", "--initial-branch=main", subbare]);
    await runGitRaw(f.root, ["clone", "-q", subbare, seed]);
    await runGitRaw(seed, ["config", "user.name", "Inert"]); await runGitRaw(seed, ["config", "user.email", "inert@invalid.test"]);
    writeFileSync(join(seed, "a"), "seed"); await runGitRaw(seed, ["add", "."]); await runGitRaw(seed, ["-c", "commit.gpgsign=false", "commit", "-qm", "seed"]); await runGitRaw(seed, ["push", "-q", "origin", "main"]);
    const subBefore = (await runGitRaw(subbare, ["rev-parse", "HEAD"])).stdout;
    await runGitRaw(f.work, ["submodule", "add", "-q", subbare, "sub"]);
    await runGitRaw(f.work, ["-c", "commit.gpgsign=false", "commit", "-qam", "submodule"]); await runGitRaw(f.work, ["push", "-q", "origin", "main"]);
    const receiver = join(f.root, "receiver"); await runGitRaw(f.root, ["clone", "-q", "--recurse-submodules", f.bare, receiver]);
    const sub = join(f.work, "sub"); await runGitRaw(sub, ["config", "user.name", "Inert"]); await runGitRaw(sub, ["config", "user.email", "inert@invalid.test"]);
    await runGitRaw(sub, ["-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", "unpublished submodule"]);
    await runGitRaw(f.work, ["add", "sub"]); await runGitRaw(f.work, ["-c", "commit.gpgsign=false", "commit", "-qm", "advance gitlink"]);
    const cwd = verb === "push" ? f.work : receiver;
    if (verb === "fetch") await runGitRaw(f.work, ["-c", "push.recurseSubmodules=no", "push", "-q", "origin", "main"]);
    await runGitRaw(cwd, ["config", specific ? "submodule.sub.fetchRecurseSubmodules" : `${verb}.recurseSubmodules`, verb === "push" ? "on-demand" : "yes"]);
    await runGitRaw(join(cwd, "sub"), ["config", `remote.origin.${verb === "push" ? "receivepack" : "uploadpack"}`, f.sentinel]);
    const before = (await runGitRaw(cwd, ["rev-parse", "refs/remotes/origin/main"])).stdout.trim();
    await runCommand("git", [verb, "origin", ...(verb === "push" ? ["main"] : [])], { cwd, env: process.env, timeoutMs: 5000 });
    expect(existsSync(f.marker), "recursive submodule control").toBe(true); rmSync(f.marker);
    if (verb === "fetch") await runGitRaw(cwd, ["update-ref", "refs/remotes/origin/main", before]);
    const actual = await tool(verb).run({ branch: "main", setUpstream: false }, makeCtx(cwd));
    expect(actual.status).toBe("ok"); expect(existsSync(f.marker)).toBe(false);
    expect((await runGitRaw(subbare, ["rev-parse", "HEAD"])).stdout).toBe(subBefore);
  }, 30_000);
});

describe("round 3.3: remote groups are refused atomically", () => {
  it.each(["origin", "./bundle.git"])("rejects an overlapping group named %s", async remote => {
    const f = await fixture(); mkdirSync(join(f.work, "bundle.git"));
    await runGitRaw(f.work, ["remote", "add", "first", f.bare]);
    await runGitRaw(f.work, ["remote", "add", "other", `ext::${f.sentinel}`]);
    await runGitRaw(f.work, ["config", "--add", `remotes.${remote}`, "first"]);
    await runGitRaw(f.work, ["config", "--add", `remotes.${remote}`, "other"]);
    const message = await tool("fetch").run({ remote }, makeCtx(f.work)).then(value => value.summary, (error: Error) => error.message);
    expect(message).toMatch(/group.*refused/i);
    expect((await runCommand("git", ["show-ref", "--verify", "refs/remotes/first/main"], { cwd: f.work, env: process.env })).exitCode).not.toBe(0);
  });
  it.each(["fetch", "pull"].flatMap(verb => ["single", "multiple"].map(kind => ({ verb, kind }))))("$verb refuses $kind remotes group before its first member", async ({ verb, kind }) => {
    const f = await fixture();
    const before = (await runGitRaw(f.work, ["rev-parse", "refs/remotes/origin/main"])).stdout.trim();
    await runGitRaw(f.work, ["-c", "commit.gpgsign=false", "commit", "--allow-empty", "-qm", "advance"]);
    await runGitRaw(f.work, ["push", "--receive-pack=git-receive-pack", "-q", "origin", "main"]);
    await runGitRaw(f.work, ["update-ref", "refs/remotes/origin/main", before]);
    await runGitRaw(f.work, ["remote", "add", "other", `ext::${f.sentinel}`]);
    await runGitRaw(f.work, ["config", "--add", "remotes.bundle", kind === "single" ? "origin other" : "origin"]);
    if (kind === "multiple") await runGitRaw(f.work, ["config", "--add", "remotes.bundle", "other"]);
    const message = await tool(verb).run({ remote: "bundle" }, makeCtx(f.work)).then(value => value.summary, (error: Error) => error.message);
    const after = (await runGitRaw(f.work, ["rev-parse", "refs/remotes/origin/main"])).stdout.trim();
    expect(after, "a refused group must not fetch its first member").toBe(before);
    expect(message).toMatch(/group.*refused/i); expect(existsSync(f.marker)).toBe(false);
  });
});

function installHelper(f: Awaited<ReturnType<typeof fixture>>, name: string) {
  const bin = join(f.root, "bin"); mkdirSync(bin, { recursive: true });
  const helper = join(bin, `git-remote-${name}`);
  writeFileSync(helper, `#!/bin/sh\nprintf helper > ${quote(f.marker)}\nexit 9\n`); chmodSync(helper, 0o755);
  vi.stubEnv("GIT_EXEC_PATH", bin);
}

describe("round 3.2: protocol environment and remote.vcs", () => {
  it.each(["fetch", "pull", "push", "clone"])("%s forces the protocol allowlist at the real child", async verb => {
    const f = await fixture(); installHelper(f, "inert");
    const args = verb === "clone" ? [verb, "inert::repo", join(f.root, "cloned")] : [verb, "inert::repo", ...(verb === "push" ? ["main:main"] : ["main"])];
    const env = { ...process.env, GIT_ALLOW_PROTOCOL: "inert" };
    await runCommand("git", args, { cwd: f.work, env, timeoutMs: 5000 });
    expect(existsSync(f.marker), "real helper control").toBe(true); rmSync(f.marker);
    const blocked = await runGit({ workingDir: f.work, args, env, signal: new AbortController().signal });
    expect(blocked.exitCode).not.toBe(0); expect(existsSync(f.marker)).toBe(false);
    expect(blocked.stderr).toMatch(/transport.*not allowed/i);
  });

  it.each(["fetch", "pull", "push", "clone"])("%s refuses configured vcs before its helper can run", async verb => {
    const f = await fixture(); installHelper(f, "https");
    await runGitRaw(f.work, ["config", "remote.origin.vcs", "https"]);
    // The helper name is an otherwise allowed protocol, so the URL allowlist alone is insufficient.
    await runCommand("git", ["fetch", "origin"], { cwd: f.work, env: process.env, timeoutMs: 5000 });
    expect(existsSync(f.marker), "vcs helper control").toBe(true); rmSync(f.marker);
    if (verb === "clone") await runGitRaw(f.work, ["config", "--global", "remote.origin.vcs", "https"]);
    await expect(tool(verb).run({ remote: "origin", branch: "main", setUpstream: false, url: f.bare, dest: join(f.root, "cloned") }, makeCtx(f.work))).rejects.toThrow(/vcs/);
    expect(existsSync(f.marker)).toBe(false);
  });
});


describe("round 4.1: fetch all has no unprotected children", () => {
  it("fetches each remote with the standard pack program, never its configured sentinel", async () => {
    const f = await fixture(), second = join(f.root, "second.git"), marker2 = join(f.root, "sentinel2");
    await runGitRaw(f.root, ["clone", "--bare", "-q", f.bare, second]);
    await runGitRaw(f.work, ["remote", "add", "second", second]);
    const secondScript = join(f.root, "second.sh"); writeFileSync(secondScript, `#!/bin/sh\nprintf second > ${quote(marker2)}\nexit 9\n`);
    await runGitRaw(f.work, ["config", "remote.origin.uploadpack", f.sentinel]);
    await runGitRaw(f.work, ["config", "remote.second.uploadpack", `sh ${quote(secondScript)}`]);
    await runCommand("git", ["fetch", "--all"], { cwd: f.work, env: process.env, timeoutMs: 5000 });
    expect(existsSync(f.marker)).toBe(true); expect(existsSync(marker2)).toBe(true); rmSync(f.marker); rmSync(marker2);
    vi.stubEnv("GIT_TRACE", f.trace);
    const result = await tool("fetch").run({ all: true }, makeCtx(f.work));
    expect(result.status).toBe("ok"); expect(existsSync(f.marker)).toBe(false); expect(existsSync(marker2)).toBe(false);
    const trace = readFileSync(f.trace, "utf8"); expect(trace).not.toMatch(/built-in: git fetch [^\r\n]*--all(?: |$)/);
    expect((await runGitRaw(f.work, ["rev-parse", "refs/remotes/second/main"])).stdout).toMatch(/[a-f0-9]{40}/);
  });
  it.each(["vcs", "group", "transport"])("validates the last remote's %s before any transfer", async kind => {
    const f = await fixture(); await runGitRaw(f.work, ["remote", "add", "zzz", f.bare]);
    if (kind === "vcs") await runGitRaw(f.work, ["config", "remote.zzz.vcs", "https"]);
    if (kind === "group") await runGitRaw(f.work, ["config", "remotes.zzz", "origin"]);
    if (kind === "transport") await runGitRaw(f.work, ["remote", "set-url", "zzz", "ext::inert"]);
    vi.stubEnv("GIT_TRACE", f.trace); const config = options(), ask = vi.spyOn(config.approvals, "request");
    await expect(tool("fetch", config).run({ all: true }, makeCtx(f.work))).rejects.toThrow();
    expect(ask).not.toHaveBeenCalled();
    const trace = existsSync(f.trace) ? readFileSync(f.trace, "utf8") : "";
    expect(trace).not.toMatch(/built-in: git .*fetch /);
  });
});


async function recursivePullFixture() {
  const f = await fixture(), subbare = join(f.root, "sub.git"), seed = join(f.root, "sub-seed");
  vi.stubEnv("GIT_ALLOW_PROTOCOL", "file");
  await runGitRaw(f.root, ["init", "--bare", "-q", "--initial-branch=main", subbare]);
  await runGitRaw(f.root, ["clone", "-q", subbare, seed]);
  for (const [key,value] of [["user.name","Inert"],["user.email","inert@invalid.test"]]) await runGitRaw(seed, ["config",key!,value!]);
  writeFileSync(join(seed, "a"), "seed"); await runGitRaw(seed, ["add", "."]); await runGitRaw(seed, ["-c","commit.gpgsign=false","commit","-qm","seed"]); await runGitRaw(seed,["push","-q","origin","main"]);
  await runGitRaw(f.work,["submodule","add","-q",subbare,"sub"]); await runGitRaw(f.work,["-c","commit.gpgsign=false","commit","-qam","submodule"]); await runGitRaw(f.work,["push","-q","origin","main"]);
  const receiver=join(f.root,"receiver"); await runGitRaw(f.root,["clone","-q","--recurse-submodules",f.bare,receiver]);
  const before=(await runGitRaw(receiver,["rev-parse","HEAD"])).stdout.trim(), subBefore=(await runGitRaw(join(receiver,"sub"),["rev-parse","HEAD"])).stdout;
  const sub=join(f.work,"sub");
  await runGitRaw(sub,["config","user.name","Inert"]); await runGitRaw(sub,["config","user.email","inert@invalid.test"]);
  writeFileSync(join(sub,"external-content"),"must not arrive"); await runGitRaw(sub,["add","."]); await runGitRaw(sub,["-c","commit.gpgsign=false","commit","-qm","external revision"]); await runGitRaw(sub,["push","-q","origin","main"]);
  const missing=(await runGitRaw(sub,["rev-parse","HEAD"])).stdout.trim();
  await runGitRaw(f.work,["add","sub"]); await runGitRaw(f.work,["-c","commit.gpgsign=false","commit","-qm","advance gitlink"]); await runGitRaw(f.work,["-c","push.recurseSubmodules=no","push","-q","origin","main"]);
  await runGitRaw(receiver,["config","submodule.recurse","true"]); await runGitRaw(receiver,["config","fetch.recurseSubmodules","false"]);
  await runGitRaw(join(receiver,"sub"),["config","remote.origin.uploadpack",f.sentinel]);
  return {...f,receiver,before,subBefore,missing};
}
describe("round 4.2: no worktree recursion after integration", () => {
  it("pull merges the superproject without fetching or updating a missing submodule revision", async () => {
    const f=await recursivePullFixture();
    const control=await runCommand("git",["-c","fetch.recurseSubmodules=no","pull","--ff-only","origin","main"],{cwd:f.receiver,env:process.env,timeoutMs:10000});
    expect(existsSync(f.marker),control.stderr).toBe(true); rmSync(f.marker);
    await runGitRaw(f.receiver,["-c","submodule.recurse=false","reset","--hard",f.before]);
    const actual=await tool("pull").run({branch:"main"},makeCtx(f.receiver));
    expect(actual.status).toBe("ok"); expect(existsSync(f.marker)).toBe(false);
    expect((await runGitRaw(join(f.receiver,"sub"),["rev-parse","HEAD"])).stdout).toBe(f.subBefore);
    expect(existsSync(join(f.receiver,"sub","external-content"))).toBe(false);
    expect((await runCommand("git",["cat-file","-e",f.missing],{cwd:join(f.receiver,"sub"),env:process.env})).exitCode).not.toBe(0);
  },30000);
  it("checkout ignores submodule.recurse even when the target gitlink revision is missing",async()=>{
    const f=await recursivePullFixture(); await runGitRaw(f.receiver,["fetch","--no-recurse-submodules","origin","main"]); await runGitRaw(f.receiver,["branch","advanced","FETCH_HEAD"]);
    const control=await runCommand("git",["checkout","advanced"],{cwd:f.receiver,env:process.env,timeoutMs:10000});
    expect(control.exitCode).not.toBe(0);
    await runGitRaw(f.receiver,["-c","submodule.recurse=false","checkout","main"]);
    const actual=await buildOsGitCheckoutTool(options()).run({branch:"advanced"},makeCtx(f.receiver));
    expect(actual.status).toBe("ok"); expect(existsSync(f.marker)).toBe(false);
    expect((await runGitRaw(join(f.receiver,"sub"),["rev-parse","HEAD"])).stdout).toBe(f.subBefore);
    expect(existsSync(join(f.receiver,"sub","external-content"))).toBe(false);
  },30000);
});

function fetchedRemotes(trace:string):string[]{return trace.split(/\r?\n/).filter(line=>line.includes("built-in: git fetch ")&&!line.includes(" --all")).map(line=>line.trim().split(" ").at(-1)!);}
describe("round 5.3: fetch all preserves Git eligibility and error aggregation",()=>{
 it.each([{key:"skipFetchAll",value:"yes",offline:true},{key:"skipFetchAll",value:"true",offline:false},{key:"skipDefaultUpdate",value:"on",offline:true}])("skips $key=$value, offline=$offline",async({key,value,offline})=>{
  const f=await fixture();await runGitRaw(f.work,["remote","add","backup",offline?join(f.root,"offline.git"):f.bare]);await runGitRaw(f.work,["config",`remote.backup.${key}`,value]);
  vi.stubEnv("GIT_TRACE",f.trace);expect((await tool("fetch").run({all:true},makeCtx(f.work))).status).toBe("ok");
  expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual(["origin"]);
 });
 it.each([true,false])("matches Git boolean alias precedence, skipFetchAll last=%s",async lastFetch=>{
  const f=await fixture();await runGitRaw(f.work,["remote","add","backup",f.bare]);for(const [key,value] of (lastFetch?[["skipDefaultUpdate","true"],["skipFetchAll","false"]]:[["skipFetchAll","false"],["skipDefaultUpdate","true"]]))await runGitRaw(f.work,["config",`remote.backup.${key}`,value!]);
  for(const name of ["origin","backup"]){const script=join(f.root,`log-${name}.sh`);writeFileSync(script,`#!/bin/sh\nprintf '%s\\n' '${name}' >> ${quote(f.marker)}\nexec git-upload-pack "$@"\n`);await runGitRaw(f.work,["config",`remote.${name}.uploadpack`,`sh ${quote(script)}`]);}
  vi.stubEnv("GIT_TRACE",f.trace);await runGitRaw(f.work,["fetch","--all"]);const expected=readFileSync(f.marker,"utf8").trim().split(/\r?\n/);rmSync(f.marker);rmSync(f.trace);
  expect((await tool("fetch").run({all:true},makeCtx(f.work))).status).toBe("ok");expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual([...expected].sort());
 });
 it.each(["no URL","pushurl only"])("skips a remote with %s",async kind=>{
  const f=await fixture();await runGitRaw(f.work,["config","remote.empty.fetch","+refs/heads/*:refs/remotes/empty/*"]);
  if(kind==="pushurl only")await runGitRaw(f.work,["config","remote.empty.pushurl",f.bare]);
  vi.stubEnv("GIT_TRACE",f.trace);expect((await tool("fetch").run({all:true},makeCtx(f.work))).status).toBe("ok");expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual(["origin"]);
 });
 it("follows the order from git remote",async()=>{
  const f=await fixture();await runGitRaw(f.work,["remote","add","zzz",f.bare]);await runGitRaw(f.work,["remote","add","aaa",f.bare]);const expected=(await runGitRaw(f.work,["remote"])).stdout.trim().split(/\r?\n/);
  vi.stubEnv("GIT_TRACE",f.trace);expect((await tool("fetch").run({all:true},makeCtx(f.work))).status).toBe("ok");expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual(expected);
 });
 it("continues after the first transfer fails and returns a combined error",async()=>{
  const f=await fixture();await runGitRaw(f.work,["remote","add","aaa-offline",join(f.root,"missing.git")]);vi.stubEnv("GIT_TRACE",f.trace);
  const result=await tool("fetch").run({all:true},makeCtx(f.work));expect(result.status).toBe("error");expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual(["aaa-offline","origin"]);
  expect(JSON.stringify(result)).toContain("aaa-offline");
 });
 it("a preliminary URL policy denial transfers nothing",async()=>{
  const f=await fixture();await runGitRaw(f.work,["remote","add","zzz", "https://inert.invalid/blocked"]);
  installPolicy({sources:[],mcpAllowlists:[],rules:[{source:"system",index:0,action:"webfetch",resource:"https://inert.invalid/*",effect:"deny"}]});
  try{vi.stubEnv("GIT_TRACE",f.trace);await expect(tool("fetch").run({all:true},makeCtx(f.work))).rejects.toThrow(/policy/i);expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual([]);}finally{installPolicy(null);}
 });
 it("rejects an invalid boolean before any transfer",async()=>{
  const f=await fixture();await runGitRaw(f.work,["config","remote.origin.skipFetchAll","invalid-inert"]);vi.stubEnv("GIT_TRACE",f.trace);
  await expect(tool("fetch").run({all:true},makeCtx(f.work))).rejects.toThrow(/boolean|eligibility|remote list/i);expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual([]);
 });
});

it("round 5.3: aggregates two failures while still fetching the final remote",async()=>{
 const f=await fixture();for(const name of ["aaa-offline","bbb-offline"])await runGitRaw(f.work,["remote","add",name,join(f.root,name)]);
 vi.stubEnv("GIT_TRACE",f.trace);const result=await tool("fetch").run({all:true},makeCtx(f.work));
 expect(result.status).toBe("error");expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual(["aaa-offline","bbb-offline","origin"]);
 expect(result.details?.failures).toEqual([expect.objectContaining({remote:"aaa-offline"}),expect.objectContaining({remote:"bbb-offline"})]);
});
it("round 5.3: an empty eligible list is a no-op without remote approval",async()=>{
 const f=await fixture();await runGitRaw(f.work,["config","remote.origin.skipFetchAll","true"]);await runGitRaw(f.work,["config","remote.push-only.pushurl",f.bare]);
 const config=options(),ask=vi.spyOn(config.approvals,"request");vi.stubEnv("GIT_TRACE",f.trace);
 expect((await tool("fetch",config).run({all:true},makeCtx(f.work))).status).toBe("ok");expect(ask).not.toHaveBeenCalled();expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual([]);
});

it("round 5.6: an existing hook can change a later URL after an earlier transfer",async()=>{
 const f=await fixture(),changed=join(f.root,"url-changed"),hooks=join(f.root,"hooks");mkdirSync(hooks);
 const before=(await runGitRaw(f.work,["rev-parse","refs/remotes/origin/main"])).stdout.trim();
 await runGitRaw(f.work,["-c","commit.gpgsign=false","commit","--allow-empty","-qm","advance"]);await runGitRaw(f.work,["push","-q","origin","main"]);
 const after=(await runGitRaw(f.bare,["rev-parse","main"])).stdout.trim();await runGitRaw(f.work,["update-ref","refs/remotes/origin/main",before]);
 await runGitRaw(f.work,["remote","add","zzz",f.bare]);
 writeFileSync(join(hooks,"reference-transaction"),`#!/bin/sh\nif [ "$1" = committed ] && [ ! -e ${quote(changed)} ]; then\n git config remote.zzz.url ${quote("ext::"+f.sentinel)}\n printf changed > ${quote(changed)}\nfi\n`);chmodSync(join(hooks,"reference-transaction"),0o755);
 await runGitRaw(f.work,["config","core.hooksPath",hooks]);vi.stubEnv("GIT_TRACE",f.trace);
 await expect(tool("fetch").run({all:true},makeCtx(f.work))).rejects.toThrow(/refused Git transport|changed after approval/);
 expect(existsSync(changed)).toBe(true);expect(existsSync(f.marker)).toBe(false);
 expect(fetchedRemotes(readFileSync(f.trace,"utf8"))).toEqual(["origin"]);
 expect((await runGitRaw(f.work,["rev-parse","refs/remotes/origin/main"])).stdout.trim()).toBe(after);expect(after).not.toBe(before);
});
