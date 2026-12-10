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
    if (process.env.ATOMIC_AGENT_GIT_FIXTURE_WORKER === "1") return body();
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
