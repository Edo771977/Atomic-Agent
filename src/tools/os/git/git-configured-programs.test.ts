import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sandboxGitArgs } from "../../../sandbox/sandbox-git.js";
import { runCommand } from "../../../sandbox/command-runner.js";
import { osGitStatusTool } from "./git-status.js";
import { osGitDiffTool } from "./git-diff.js";
import { osGitShowTool } from "./git-show.js";
import { osGitLogTool } from "./git-log.js";
import { osGitBlameTool } from "./git-blame.js";
import { buildOsGitAddTool } from "./git-add.js";
import { buildOsGitCheckoutTool } from "./git-checkout.js";
import { buildOsGitCommitTool } from "./git-commit.js";
import { buildOsGitRemoteTool } from "./git-remote.js";
import { buildOsGitInitTool } from "./git-init.js";
import { buildOsGitFetchTool } from "./git-fetch.js";
import { buildOsGitPullTool } from "./git-pull.js";
import { buildOsGitPushTool } from "./git-push.js";
import { buildOsGitCloneTool } from "./git-clone.js";
import { runGit } from "./git-runner.js";
import { makeApprovingGate, makeCtx, makeGitRepo, runGitRaw } from "./test-helpers.js";

const roots: string[] = [];
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it.each(["log","show"])("round 6.3: %s suppresses configured signature verification without losing metadata",async name=>{
 const f=await fixture(),tree=(await runGitRaw(f.work,["rev-parse","HEAD^{tree}"])).stdout.trim();
 const payload=`tree ${tree}\nauthor Inert <inert@invalid.test> 1704067200 +0000\ncommitter Inert <inert@invalid.test> 1704067200 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n aW5lcnQ=\n -----END PGP SIGNATURE-----\n\ninert signed fixture\n`;
 const hashed=await runCommand("git",["hash-object","-t","commit","-w","--stdin"],{cwd:f.work,input:payload,env:{...process.env},timeoutMs:10000});
 expect(hashed.exitCode).toBe(0);const sha=hashed.stdout.trim();await runGitRaw(f.work,["update-ref","refs/heads/main",sha]);
 await runGitRaw(f.work,["config","log.showSignature","true"]);program(f,"inert-gpg","cat >/dev/null; exit 1");
 await runGitRaw(f.work,["config","gpg.program",posix(join(f.root,"inert-gpg.sh"))]);
 await runGitRaw(f.work,[name,"--no-patch","HEAD"]);expect(existsSync(f.marker)).toBe(true);clear(f);
 const result=await (name==="log"?osGitLogTool:osGitShowTool).run(name==="log"?{limit:1}:{revision:"HEAD"},makeCtx(f.work));
 expect(result.status).toBe("ok");expect(JSON.stringify(result)).toContain(sha);expect(existsSync(f.marker)).toBe(false);
});
const posix = (path: string) => path.replaceAll("\\", "/");
const quote = (path: string) => "'" + posix(path).replaceAll("'", "'\\''") + "'";
const options = () => ({ approvals: makeApprovingGate(), approvalRequired: true, isRemoteSyncEnabled: () => true, env: {}, urlDataGuard: "off" as const });
async function fixture() {
  const root = mkdtempSync(join(tmpdir(), "git-programs-")); roots.push(root);
  const global = join(root, "global"); writeFileSync(global, "");
  vi.stubEnv("GIT_CONFIG_GLOBAL", global); vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  for (const name of ["GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_EXEC_PATH", "GIT_SSH_COMMAND", "GIT_SSH", "ATOMIC_AGENT_SANDBOX"]) vi.stubEnv(name, undefined);
  const work = await makeGitRepo(); roots.push(work);
  writeFileSync(join(work, ".gitattributes"), "a filter=inert diff=inert\n");
  writeFileSync(join(work, "a"), "first\nline\n");
  await runGitRaw(work, ["add", ".gitattributes", "a"]); await runGitRaw(work, ["commit", "-qm", "first"]);
  await runGitRaw(work, ["branch", "old"]);
  writeFileSync(join(work, "a"), "second\nline\n");
  await runGitRaw(work, ["commit", "-qam", "second"]);
  const bare = join(root, "remote.git"); await runGitRaw(root, ["clone", "--bare", "-q", work, bare]);
  await runGitRaw(work, ["remote", "add", "origin", bare]); await runGitRaw(work, ["fetch", "-q", "origin"]);
  const marker = join(root, "marker"), hooks = join(root, "hooks"); mkdirSync(hooks);
  return { root, global, work, bare, marker, hooks };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
function program(f: Fixture, name: string, body: string) {
  const path = join(f.root, name + ".sh");
  writeFileSync(path, "#!/bin/sh\nprintf '%s\\n' '" + name + "' >> " + quote(f.marker) + "\n" + body + "\n");
  chmodSync(path, 0o755); return "sh " + quote(path);
}
function clear(f: Fixture) { if (existsSync(f.marker)) rmSync(f.marker); }
async function invoke(f: Fixture, name: string) {
  const config = options(), ctx = makeCtx(f.work);
  switch (name) {
    case "status": return osGitStatusTool.run({}, ctx);
    case "diff": return osGitDiffTool.run({}, ctx);
    case "show": return osGitShowTool.run({ revision: "HEAD" }, ctx);
    case "blame": return osGitBlameTool.run({ path: "a" }, ctx);
    case "add": return buildOsGitAddTool(config).run({ paths: ["a"] }, ctx);
    case "unstage": return buildOsGitAddTool(config).run({ paths: ["a"], unstage: true }, ctx);
    case "unstage-all": return buildOsGitAddTool(config).run({ all: true, unstage: true }, ctx);
    case "checkout": return buildOsGitCheckoutTool(config).run({ branch: "old" }, ctx);
    case "commit": return buildOsGitCommitTool(config).run({ message: "inert change", paths: ["a"] }, ctx);
    case "remote": return buildOsGitRemoteTool(config).run({ action: "remove", name: "origin" }, ctx);
    case "init": return buildOsGitInitTool(config).run({ path: join(f.work, "initialized") }, ctx);
    case "fetch": return buildOsGitFetchTool(config).run({}, ctx);
    case "pull": return buildOsGitPullTool(config).run({ branch: "main" }, ctx);
    case "push": return buildOsGitPushTool(config).run({ branch: "main", setUpstream: false }, ctx);
    case "clone": return buildOsGitCloneTool(config).run({ url: f.bare, dest: join(f.work, "cloned") }, ctx);
    default: throw new Error("Unknown inert program fixture");
  }
}
async function advanceRemote(f: Fixture) {
  const writer = join(f.root, "writer"); await runGitRaw(f.root, ["clone", "-q", f.bare, writer]);
  await runGitRaw(writer, ["config", "user.name", "Inert"]); await runGitRaw(writer, ["config", "user.email", "inert@invalid.test"]);
  writeFileSync(join(writer, "a"), "remote advance\nline\n"); await runGitRaw(writer, ["-c", "commit.gpgsign=false", "commit", "-qam", "advance"]); await runGitRaw(writer, ["push", "-q", "origin", "main"]);
}

describe("round 5.5: read-only diff programs are disabled", () => {
  it("diff disables diff.external while preserving the actual patch", async () => {
    const f = await fixture(); writeFileSync(join(f.work, "a"), "dirty!\nline\n");
    await runGitRaw(f.work, ["config", "diff.external", program(f, "external", "exit 0")]);
    await runGitRaw(f.work, ["diff"]); expect(existsSync(f.marker)).toBe(true); clear(f);
    const result = await invoke(f, "diff"); expect(result.status).toBe("ok"); expect(existsSync(f.marker)).toBe(false);
    expect(result.summary).toContain("+dirty");
  });
  it.each(["diff", "show", "blame", "log patch"])("%s disables textconv and still succeeds", async name => {
    const f = await fixture(); writeFileSync(join(f.work, "a"), "dirty!\nline\n");
    await runGitRaw(f.work, ["config", "diff.inert.textconv", program(f, "textconv", 'cat "$1"')]);
    await runGitRaw(f.work, ["show", "--textconv", "HEAD"]); expect(existsSync(f.marker)).toBe(true); clear(f);
    if (name === "log patch") expect((await runGit({ workingDir: f.work, args: ["log", "-p", "-1"], signal: makeCtx(f.work).signal })).exitCode).toBe(0);
    else expect((await invoke(f, name)).status).toBe("ok");
    expect(existsSync(f.marker)).toBe(false);
  });
});

describe("round 5.5: filter invocation matrix remains explicit", () => {
  it.each(["clean", "smudge"].flatMap(driver => ["status", "diff", "add", "unstage", "checkout", "commit", "show", "blame"].map(name => ({ driver, name }))))("$driver on $name", async ({ driver, name }) => {
    const f = await fixture();
    await runGitRaw(f.work, ["config", "filter.inert." + driver, program(f, driver, "cat")]);
    await runGitRaw(f.work, driver === "clean" ? ["hash-object", "--path=a", "a"] : ["cat-file", "--filters", "HEAD:a"]);
    expect(existsSync(f.marker), "the configured filter positive control").toBe(true); clear(f);
    writeFileSync(join(f.work, "a"), name === "checkout" ? "second\nline\n" : "dirty!\nline\n");
    expect((await invoke(f, name)).status).toBe("ok");
    const expected = driver === "smudge" ? name === "checkout" : !["show", "blame"].includes(name);
    expect(existsSync(f.marker)).toBe(expected);
  });
});

describe("round 5.5: credential and index helpers remain configured programs", () => {
  it.each(["fetch", "pull", "push", "clone"])("%s can invoke credential.helper", async name => {
    const f = await fixture(); let requests = 0;
    const server = createServer((_request, response) => { requests++; response.writeHead(401, { "WWW-Authenticate": 'Basic realm="inert"' }); response.end(); });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address(); if (address === null || typeof address === "string") throw new Error("No local fixture port");
      const url = "http://127.0.0.1:" + address.port + "/repo";
      await runGitRaw(f.work, ["config", "--file", f.global, "credential.helper", "!" + program(f, "credential", "exit 0")]);
      await runGitRaw(f.work, ["remote", "set-url", "origin", url]);
      if (name === "clone") await buildOsGitCloneTool(options()).run({ url, dest: join(f.work, "cloned") }, makeCtx(f.work)).catch(() => undefined);
      else await invoke(f, name).catch(() => undefined);
      expect(requests).toBeGreaterThan(0); expect(existsSync(f.marker)).toBe(true);
    } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
  });
  it.each(["status", "diff", "add", "unstage", "checkout", "commit", "pull"])("%s can invoke core.fsmonitor", async name => {
    const f = await fixture(); if (name === "pull") await advanceRemote(f);
    await runGitRaw(f.work, ["config", "core.fsmonitor", program(f, "fsmonitor", "exit 1")]);
    if (["status", "diff", "add", "unstage", "commit"].includes(name)) writeFileSync(join(f.work, "a"), "dirty!\nline\n");
    expect((await invoke(f, name)).status).toBe("ok"); expect(existsSync(f.marker)).toBe(true);
  });
});

const hookCases = [
  { hook: "pre-push", name: "push" },
  ...["init", "unstage-all", "checkout", "commit", "remote", "fetch", "pull", "push", "clone"].map(name => ({ hook: "reference-transaction", name })),
  { hook: "post-merge", name: "pull" }, { hook: "post-checkout", name: "checkout" }, { hook: "post-checkout", name: "clone" },
  ...["pre-commit", "commit-msg", "post-commit"].map(hook => ({ hook, name: "commit" })),
];
it.each(hookCases)("round 5.5: $hook runs on $name with core.hooksPath", async ({ hook, name }) => {
  const f = await fixture();
  if (["fetch", "pull"].includes(name)) await advanceRemote(f);
  if (["commit", "push"].includes(name)) {
    writeFileSync(join(f.work, "a"), "dirty!\nline\n");
    if (name === "push") await runGitRaw(f.work, ["commit", "-qam", "advance"]);
  }
  const path = join(f.hooks, hook); writeFileSync(path, "#!/bin/sh\nprintf hook >> " + quote(f.marker) + "\n"); chmodSync(path, 0o755);
  await runGitRaw(f.work, ["config", "--file", f.global, "core.hooksPath", f.hooks]);
  let expected = true;
  if (hook === "reference-transaction" && ["init", "remote"].includes(name)) {
    await runGitRaw(f.work, ["update-ref", "refs/heads/hook-control", "HEAD"]); expect(existsSync(f.marker)).toBe(true); clear(f);
    if (name === "init") await runGitRaw(f.root, ["init", "--initial-branch=main", join(f.root, "raw-init")]);
    else {
      await runGitRaw(f.work, ["remote", "add", "raw-remove", f.bare]); await runGitRaw(f.work, ["update-ref", "refs/remotes/raw-remove/main", "HEAD"]); clear(f);
      await runGitRaw(f.work, ["remote", "remove", "raw-remove"]);
    }
    expected = existsSync(f.marker); console.info("reference hook raw Git availability", { name, invoked: expected }); clear(f);
  }
  const result = hook === "reference-transaction" && name === "checkout"
    ? await buildOsGitCheckoutTool(options()).run({ branch: "created", create: true }, makeCtx(f.work)) : await invoke(f, name);
  expect(result.status).toBe("ok"); expect(existsSync(f.marker)).toBe(expected);
});

it.each(["fetch", "pull"])("round 5.5: %s neutralizes alternateRefsCommand in child rev-list", async name => {
  const f = await fixture(); await advanceRemote(f);
  const alternate = join(f.root, "alternate.git"); await runGitRaw(f.root, ["clone", "--bare", "-q", f.work, alternate]);
  writeFileSync(join(f.work, ".git/objects/info/alternates"), posix(join(alternate, "objects")) + "\n");
  const sha = (await runGitRaw(f.work, ["rev-parse", "HEAD"])).stdout.trim();
  await runGitRaw(f.work, ["config", "core.alternateRefsCommand", program(f, "alternate-refs", "printf '%s\\n' " + sha)]);
  await runGitRaw(f.work, ["rev-list", "--all", "--alternate-refs"]); expect(existsSync(f.marker)).toBe(true); clear(f);
  expect((await invoke(f, name)).status).toBe("ok"); expect(existsSync(f.marker)).toBe(false);
  expect((await runGitRaw(f.work, ["rev-parse", name === "pull" ? "HEAD" : "refs/remotes/origin/main"])).stdout).toBe((await runGitRaw(f.bare, ["rev-parse", "main"])).stdout);
});

it.each(["filter", "external", "textconv", "alternateRefs"])("round 5.5: workspace prefix alone does not neutralize %s", async kind => {
  const f = await fixture(); let args: string[];
  if (kind === "filter") {
    await runGitRaw(f.work, ["config", "filter.inert.clean", program(f, "workspace-filter", "cat")]); args = ["hash-object", "--path=a", "a"];
  } else if (kind === "external") {
    writeFileSync(join(f.work, "a"), "dirty!\nline\n"); await runGitRaw(f.work, ["config", "diff.external", program(f, "workspace-external", "exit 0")]); args = ["diff"];
  } else if (kind === "textconv") {
    await runGitRaw(f.work, ["config", "diff.inert.textconv", program(f, "workspace-textconv", 'cat "$1"')]); args = ["show", "HEAD"];
  } else {
    const alternate = join(f.root, "prefix-alternate.git"); await runGitRaw(f.root, ["clone", "--bare", "-q", f.work, alternate]);
    writeFileSync(join(f.work, ".git/objects/info/alternates"), posix(join(alternate, "objects")) + "\n");
    const sha = (await runGitRaw(f.work, ["rev-parse", "HEAD"])).stdout.trim();
    await runGitRaw(f.work, ["config", "core.alternateRefsCommand", program(f, "workspace-alternate", "printf '%s\\n' " + sha)]); args = ["rev-list", "--all", "--alternate-refs"];
  }
  vi.stubEnv("ATOMIC_AGENT_SANDBOX", "workspace"); const prefix = sandboxGitArgs(); vi.stubEnv("ATOMIC_AGENT_SANDBOX", undefined);
  expect(prefix).toContain("core.hooksPath=/dev/null");
  const result = await runCommand("git", [...prefix, ...args], { cwd: f.work, env: process.env });
  expect(result.exitCode).toBe(0); expect(existsSync(f.marker)).toBe(true);
});

it.each(["diff", "show", "log", "blame"])("round 5.5: real Git compatibility of both disabled-diff flags on %s", async name => {
  const f = await fixture();
  await runGitRaw(f.work, ["config", "diff.external", program(f, "compat-external", "exit 0")]);
  await runGitRaw(f.work, ["config", "diff.inert.textconv", program(f, "compat-textconv", 'cat "$1"')]);
  const args = name === "blame" ? [name, "HEAD", "--no-ext-diff", "--no-textconv", "--", "a"]
    : name === "diff" ? [name, "HEAD~1", "HEAD", "--no-ext-diff", "--no-textconv", "--", "a"]
    : [name, ...(name === "log" ? ["-p", "-1"] : ["HEAD"]), "--no-ext-diff", "--no-textconv"];
  const result = await runGitRaw(f.work, args);
  expect(result.exitCode).toBe(0); expect(existsSync(f.marker)).toBe(false); expect(result.stdout.length).toBeGreaterThan(0);
});
