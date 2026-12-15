import { errorMonitor, EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import * as git from "./sandbox-git.js";
import { nativeFixturePassed } from "./sandbox-native-test-result.js";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "./command-runner.js";
import { expect, it, vi } from "vitest";

import { gitBinaryPatch } from "../tools/fusion/branch-diff.js";
import { createDirectoryIgnorePolicy } from "../tools/fusion/branch-ignore-policy.js";
import { preparePrivateGitSnapshot } from "../tools/fusion/private-git-workspace.js";
import { runGit } from "../tools/os/git/git-runner.js";
import { buildOsSandboxEnv, buildOsSandboxPolicy, wrapWithOsSandbox } from "./os-sandbox.js";

const realBubblewrap = process.platform === "linux" && process.env.ATOMIC_AGENT_REQUIRE_BWRAP === "1";
/** A timed-out Vitest body may still finish its finally later. In particular,
 * unstubAllEnvs must never clear another case's HOME/XDG/Git configuration.
 * Each native case owns a worker process as well as a unique temporary tree.
 */
function nativeCase(name: string, body: () => Promise<void>) {
  it.skipIf(!realBubblewrap)(name, async () => {
    if (process.env.ATOMIC_AGENT_GIT_FIXTURE_WORKER === "1") return withGitDiagnostics(body);
    const pattern = "^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
    const result = await runCommand(process.execPath, [
      join(process.cwd(), "node_modules/vitest/vitest.mjs"), "run", "--maxWorkers=1",
      "src/sandbox/sandbox-git-integration.test.ts", "-t", pattern,
    ], { cwd: process.cwd(), env: { ...process.env, ATOMIC_AGENT_GIT_FIXTURE_WORKER: "1" },
      timeoutMs: 60000, maxOutputBytes: 2 * 1024 * 1024 });
    expect(result.timedOut, result.stderr).toBe(false);
    expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    expect(nativeFixturePassed(result.stdout), result.stdout + result.stderr).toBe(true);
  // Cold inventory plus several attested Git/Fusion launches exceeded 15 s on
  // root/arm CI. The child has 45 s; its process has 60 s including worker setup
  // and teardown, and the parent has 75 s so command cleanup always runs first.
  }, process.env.ATOMIC_AGENT_GIT_FIXTURE_WORKER === "1" ? 45000 : 75000);
}

nativeCase("Git and Fusion keep working inside Bubblewrap with late nested and separate metadata", async () => {
  const root = await mkdtemp(join(tmpdir(), "atomic-git-sandbox-"));
  try {
    const repo = join(root, "nested");
    const metadata = join(repo, "metadata.git");
    await mkdir(repo);
    vi.stubEnv("ATOMIC_AGENT_SANDBOX", "workspace");
    const git = (args: string[]) => runGit({
      workingDir: repo, args, signal: new AbortController().signal,
      env: { GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" },
    });
    const initialized = await git(["init", "--separate-git-dir", metadata]);
    expect(initialized.exitCode, initialized.stderr).toBe(0);
    await writeFile(join(repo, "track.txt"), "old fixture\n");
    await writeFile(join(repo, ".gitignore"), "ignored/\n");
    expect((await git(["add", "track.txt", ".gitignore"])).exitCode).toBe(0);
    expect((await git(["commit", "-m", "synthetic fixture"])).exitCode).toBe(0);

    const policy = buildOsSandboxPolicy({ workspaceRoots: [root], network: false });
    const launch = wrapWithOsSandbox(process.execPath, ["-e",
      "try{require('node:fs').appendFileSync(process.argv[1],'fixture');process.exit(2)}catch(e){process.exit(e.code==='EROFS'?0:3)}",
      join(metadata, "config"),
    ], policy, { cwd: root });
    if (!launch.ok) throw new Error(launch.reason);
    expect(launch.args).toEqual(expect.arrayContaining([join(repo, ".git"), metadata]));
    const child = await runCommand(launch.command, launch.args, { cwd: root, env: buildOsSandboxEnv(process.env), fd3Input: launch.fd3Input });
    expect(child.exitCode, child.stderr).toBe(0);

    const task = join(root, "task");
    await mkdir(task);
    await writeFile(join(task, "track.txt"), "new fixture\n");
    expect(await gitBinaryPatch(repo, task, ["track.txt"])).toContain("+new fixture");
    const classify = await createDirectoryIgnorePolicy({
      originalDir: repo, baseDir: repo, probeDir: join(root, "probe"), copy: copyFile,
    });
    expect(await classify?.(["ignored"])).toEqual(new Set(["ignored"]));

    const head = (await git(["rev-parse", "HEAD"])).stdout.trim();
    const snapshot = await preparePrivateGitSnapshot({ source: repo, head, seed: join(root, "snapshot.git") });
    expect(snapshot.commit).toBe(head);
    expect(snapshot.trackedPaths).toContain("track.txt");
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

for (const kind of ["configured", "xdg"]) nativeCase(`round 4 point 3: Git status and Fusion use the same ${kind} global exclusions in Safe Mode`, async () => {
  const root = await mkdtemp(join(tmpdir(), "atomic-git-global-"));
  try {
    const home = join(root, "home");
    const repo = join(root, "repo");
    const xdg = join(home, "xdg");
    await mkdir(join(xdg, "git"), { recursive: true });
    await mkdir(repo);
    const config = join(home, ".gitconfig");
    const rules = kind === "configured" ? join(home, "custom-ignore") : join(xdg, "git", "ignore");
    await writeFile(config, kind === "configured" ? `[core]\n\texcludesFile = "${rules}"\n` : "");
    await writeFile(rules, "global-fixture.log\n");
    vi.stubEnv("HOME", home);
    vi.stubEnv("XDG_CONFIG_HOME", xdg);
    vi.stubEnv("GIT_CONFIG_GLOBAL", config);
    const git = (args: string[]) => runGit({
      workingDir: repo, args, signal: new AbortController().signal,
      env: { GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" },
    });
    vi.stubEnv("ATOMIC_AGENT_SANDBOX", "off");
    expect((await git(["init", "-q"])).exitCode).toBe(0);
    expect((await git(["commit", "--allow-empty", "-m", "fixture"])).exitCode).toBe(0);
    await writeFile(join(repo, "global-fixture.log"), "ignored fixture");
    await writeFile(join(repo, "visible.txt"), "visible fixture");
    const off = await git(["status", "--short"]);
    expect(off.stdout).toBe("?? visible.txt\n");
    const head = (await git(["rev-parse", "HEAD"])).stdout.trim();
    const before = await preparePrivateGitSnapshot({ source: repo, head, seed: join(root, "off.git") });
    vi.stubEnv("ATOMIC_AGENT_SANDBOX", "workspace");
    const on = await git(["status", "--short"]);
    const after = await preparePrivateGitSnapshot({ source: repo, head, seed: join(root, "on.git") });
    expect(on.stdout, on.stderr).toBe(off.stdout);
    expect(after.globalExclude).toEqual(before.globalExclude);
    expect(after.ignored).toEqual(before.ignored);
    expect(after.untracked).toEqual(before.untracked);
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

nativeCase("round 5 point 8: Fusion rejects workspace-supplied ignore sources at both launch paths", async () => {
  const root = await mkdtemp(join(tmpdir(), "atomic-git-ignore-source-"));
  try {
    const repo = join(root, "repo");
    await mkdir(repo);
    vi.stubEnv("ATOMIC_AGENT_SANDBOX", "workspace");
    const git = (args: string[]) => runGit({
      workingDir: repo, args, signal: new AbortController().signal,
      env: { GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "fixture@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "fixture@example.invalid" },
    });
    expect((await git(["init", "-q"])).exitCode).toBe(0);
    expect((await git(["commit", "--allow-empty", "-m", "fixture"])).exitCode).toBe(0);
    await writeFile(join(repo, "rules"), "synthetic\n");
    expect((await git(["config", "--local", "core.excludesFile", "rules"])).exitCode).toBe(0);
    const head = (await git(["rev-parse", "HEAD"])).stdout.trim();
    await expect(preparePrivateGitSnapshot({ source: repo, head, seed: join(root, "snapshot.git") }))
      .rejects.toThrow("absolute, read-only ignore file");
    await expect(createDirectoryIgnorePolicy({
      originalDir: repo, baseDir: repo, probeDir: join(root, "probe"), copy: copyFile,
    })).rejects.toThrow("absolute, read-only ignore file");
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

// Observe only the worker's streaming Git pair. In Safe Mode the returned
// process is the attested runner. Git and bwrap share its stderr.
function maskedTail(raw: string) {
  return raw.split(/\r?\n/).filter(Boolean).slice(-5).map(line => {
    const prefix = /^(fatal|error|warning|bwrap|git):/i.exec(line)?.[0].toLowerCase();
    const reason = /broken pipe|permission denied|read-only file system|no such file or directory|early eof|unexpected disconnect|invalid pack|out of memory|operation not permitted/i.exec(line)?.[0].toLowerCase();
    return prefix ? prefix + " " + (reason ?? "[masked]") : "[masked]";
  });
}

async function withGitDiagnostics(body: () => Promise<void>, log = console.error, source: Pick<typeof git, "spawnSandboxGit"> = git) {
  const spawn = source.spawnSandboxGit;
  const started = performance.now();
  const ms = () => Math.round((performance.now() - started) * 100) / 100;
  const events: [number, string, string?][] = [];
  const children: (() => object)[] = [];
  const spy = vi.spyOn(source, "spawnSandboxGit").mockImplementation((args, cwd, options) => {
    const role = args.includes("pack-objects") ? "pack-objects" : "index-pack";
    const id = children.length + ":" + role;
    const mark = (event: string, error?: NodeJS.ErrnoException) => {
      const code = error?.code;
      events.push([ms(), id + ":" + event, code && ["ERR_STREAM_PREMATURE_CLOSE", "EPIPE", "ECONNRESET", "ERR_STREAM_DESTROYED"].includes(code) ? code : undefined]);
    };
    mark("launch");
    const child = spawn(args, cwd, options);
    mark("returned");
    let tail = "";
    let code = child.exitCode, signal = child.signalCode;
    child.stderr.on("data", (chunk: Buffer) => { tail = (tail + chunk.toString("utf8")).slice(-2048); });
    for (const name of ["stdin", "stdout", "stderr"] as const) {
      const stream = child[name];
      stream.once(name === "stdin" ? "finish" : "end", () => mark(name === "stdin" ? "stdin:finish" : name + ":end"));
      stream.once("close", () => mark(name + ":close"));
      stream.once(errorMonitor, error => mark(name + ":error", error));
    }
    (child as EventEmitter).once(errorMonitor, error => mark("error", error));
    for (const event of ["exit", "close"] as const) child.once(event, (status, sig) => {
      code = status; signal = sig; mark(event);
    });
    const read = (stream: typeof child.stdout) => ({
      ended: stream.readableEnded, closed: stream.closed, destroyed: stream.destroyed, buffered: stream.readableLength,
    });
    children.push(() => ({
      role, code, signal, tail: maskedTail(tail),
      stdin: { finished: child.stdin.writableFinished, ended: child.stdin.writableEnded,
        closed: child.stdin.closed, destroyed: child.stdin.destroyed, buffered: child.stdin.writableLength },
      stdout: read(child.stdout), stderr: read(child.stderr),
    }));
    return child;
  });
  try {
    await body();
  } catch (error) {
    log(JSON.stringify({ diagnostic: "git-pipe", elapsedMs: ms(), events, children: children.map(snapshot => snapshot()) }));
    throw error;
  } finally {
    spy.mockRestore();
  }
}

function fixture() {
  return Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    exitCode: null, signalCode: null,
  }) as unknown as ReturnType<typeof git.spawnSandboxGit>;
}

it.each([true, false])("simulated Git pipeline observes both ends, failure=%s", async fail => {
  const producer = fixture(), consumer = fixture(), log = vi.fn();
  const spawn = vi.fn().mockReturnValueOnce(producer).mockReturnValueOnce(consumer);
  const fake = () => spawn();
  const source: Pick<typeof git, "spawnSandboxGit"> = { spawnSandboxGit: fake };
  const original = Object.assign(Error("SENTINEL"), { code: "ERR_STREAM_PREMATURE_CLOSE" });
  const result = withGitDiagnostics(async () => {
    for (const command of ["pack-objects", "index-pack"]) source.spawnSandboxGit([command, "SENTINEL"], ".", { env: {} });
    producer.stderr.emit("data", Buffer.from("fatal: broken pipe SENTINEL\nbwrap: Permission denied SENTINEL\nSENTINEL"));
    producer.stdout.emit("close");
    consumer.stdin.on("error", () => {});
    consumer.stdin.emit("error", original);
    producer.emit("exit", 128, null);
    producer.emit("close", 128, null);
    consumer.emit("close", null, "SIGKILL");
    if (fail) throw original;
  }, log, source);
  if (!fail) {
    await result;
    expect(log).not.toHaveBeenCalled();
  } else {
    await expect(result).rejects.toBe(original);
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0]![0];
    expect(line).not.toContain("SENTINEL");
    expect(line).toContain("ERR_STREAM_PREMATURE_CLOSE");
    expect(line).toMatch(/stdout:close.*stdin:error/);
    const { children, elapsedMs } = JSON.parse(line);
    expect(elapsedMs).toBeGreaterThanOrEqual(0);
    expect(children[0]).toMatchObject({ role: "pack-objects", code: 128, signal: null,
      stdin: { finished: false }, stdout: { ended: false }, stderr: { ended: false },
      tail: ["fatal: broken pipe", "bwrap: permission denied", "[masked]"] });
    expect(children[1]).toMatchObject({ role: "index-pack", code: null, signal: "SIGKILL" });
  }
  expect(spawn).toHaveBeenCalledTimes(2);
  expect(source.spawnSandboxGit).toBe(fake);
});
