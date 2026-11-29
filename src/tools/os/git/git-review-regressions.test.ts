import { afterEach, describe, expect, it, vi } from "vitest";
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ToolRegistry } from "../../tool-registry.js";
import { confineReads } from "../../read-scope/index.js";
import * as scratchPaths from "../../read-scope/scratch-paths.js";
import { buildOsGitPushTool } from "./git-push.js";
import { buildOsGitFetchTool } from "./git-fetch.js";
import { buildOsGitPullTool } from "./git-pull.js";
import { buildOsGitCloneTool } from "./git-clone.js";
import { buildOsGitRemoteTool } from "./git-remote.js";
import { runGitRemote } from "./git-remote-policy.js";
import * as runner from "./git-runner.js";
import { makeApprovingGate, makeDenyingGate, makeCtx, makeGitRepo, runGitRaw } from "./test-helpers.js";

const options = () => ({ approvals: makeApprovingGate(), approvalRequired: true, isRemoteSyncEnabled: () => true, env: {}, urlDataGuard: "off" as const });
function result(input: runner.GitRunOptions, stdout = ""): runner.GitRunResult {
  return { repoRoot: input.repo ?? input.workingDir, command: "inert-git", args: input.args, exitCode: 0, signal: null, stdout, stderr: "", durationMs: 0, timedOut: false, truncated: false, inputTruncated: false };
}
afterEach(() => vi.restoreAllMocks());

describe("review 1: every effective destination", () => {
  it.each(["pushurl", "url", "pushInsteadOf"])("refuses the whole push when the second %s is unsafe", async kind => {
    const root = await makeGitRepo();
    try {
      await runGitRaw(root, ["remote", "add", "origin", "https://inert.invalid/first"]);
      const key = kind === "pushurl" ? "pushurl" : "url";
      if (kind === "pushurl") await runGitRaw(root, ["config", "--add", "remote.origin.pushurl", "https://inert.invalid/first"]);
      await runGitRaw(root, ["config", "--add", `remote.origin.${key}`, kind === "pushInsteadOf" ? "alias:second" : "ext::inert-sentinel"]);
      if (kind === "pushInsteadOf") await runGitRaw(root, ["config", "url.ext::inert-sentinel.pushInsteadOf", "alias:"]);
      const original = runner.runGit;
      const transfer = vi.fn();
      vi.spyOn(runner, "runGit").mockImplementation(async input => {
        if (input.args.includes("push")) { transfer(); return result(input); }
        return original(input);
      });
      await expect(buildOsGitPushTool(options()).run({ repo: root, branch: "main", setUpstream: false }, makeCtx(root))).rejects.toThrow(/refused Git transport/);
      expect(transfer).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("runGitRemote includes all push destinations in its transport policy", async () => {
    const root = mkdtempSync(join(tmpdir(), "git-review-"));
    try {
      const transfer = vi.fn();
      vi.spyOn(runner, "runGit").mockImplementation(async input => {
        if (input.args.includes("push")) { transfer(); return result(input); }
        return result(input, input.args.includes("--all") ? "https://inert.invalid/first\nfd::inert-sentinel\n" : "https://inert.invalid/first\n");
      });
      await expect(runGitRemote(options(), { ...makeCtx(root), repo: root, args: ["push", "origin", "main:main"] })).rejects.toThrow(/refused Git transport/);
      expect(transfer).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe("review 8: forced push refspec", () => {
  it.each(["+main", " +main"])("refuses explicit branch %j before Git", async branch => {
    const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("Git was reached"));
    await expect(buildOsGitPushTool(options()).run({ branch }, makeCtx(process.cwd()))).rejects.toThrow(/`branch` must not start with '\+'/);
    expect(run).not.toHaveBeenCalled();
  });
  it("refuses an inferred plus branch before the upstream probe", async () => {
    const run = vi.spyOn(runner, "runGit").mockImplementation(async input => result(input, "+main\n"));
    await expect(buildOsGitPushTool(options()).run({}, makeCtx(process.cwd()))).rejects.toThrow(/`branch` must not start with '\+'/);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("review 7: arbitrary helper syntax", () => {
  it.each(["custom::inert", "https::inert", "ssh::inert", "git::inert"])("refuses %s before any Git probe", async remote => {
    const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("Git was reached"));
    const config = options();
    const candidates = [buildOsGitFetchTool(config), buildOsGitPullTool(config), buildOsGitPushTool(config), buildOsGitCloneTool(config), buildOsGitRemoteTool(config)];
    for (const tool of candidates) {
      await expect(tool.run({ remote, branch: "main", url: remote, name: "origin", action: "add" }, makeCtx(process.cwd()))).rejects.toThrow(/refused Git transport/);
      expect(run).not.toHaveBeenCalled();
    }
  });

  it("refuses a configured unknown helper before transfer", async () => {
    const root = mkdtempSync(join(tmpdir(), "git-review-helper-"));
    try {
      const transfer = vi.fn();
      vi.spyOn(runner, "runGit").mockImplementation(async input => {
        if (input.args.includes("fetch")) { transfer(); return result(input); }
        return result(input, input.args.includes("get-url") ? "custom::inert" : root);
      });
      await expect(buildOsGitFetchTool(options()).run({}, makeCtx(root))).rejects.toThrow(/refused Git transport/);
      expect(transfer).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe("review 6: resolved destination approval", () => {
  it.each(["fetch", "pull"])("%s rejects a resolved unsafe transport before approval", async verb => {
    const root = mkdtempSync(join(tmpdir(), "git-review-approval-"));
    try {
      vi.spyOn(runner, "runGit").mockImplementation(async input => result(input, input.args.includes("get-url") ? "ext::inert-sentinel" : root));
      const config = options();
      const ask = vi.spyOn(config.approvals, "request");
      const tool = verb === "pull" ? buildOsGitPullTool(config) : buildOsGitFetchTool(config);
      await expect(tool.run({ remote: "origin" }, makeCtx(root))).rejects.toThrow(/refused Git transport/);
      expect(ask).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each(["fetch", "pull"])("%s previews its resolved URL without userinfo", async verb => {
    const root = mkdtempSync(join(tmpdir(), "git-review-preview-"));
    try {
      vi.spyOn(runner, "runGit").mockImplementation(async input => result(input, input.args.includes("get-url") ? "https://user:secret@inert.invalid/repo" : root));
      const config = options();
      const ask = vi.spyOn(config.approvals, "request");
      const tool = verb === "pull" ? buildOsGitPullTool(config) : buildOsGitFetchTool(config);
      await tool.run({ remote: "origin" }, makeCtx(root));
      const prompt = JSON.stringify(ask.mock.calls);
      expect(prompt).toContain("https://inert.invalid/repo");
      expect(prompt).not.toContain("secret");
      expect(prompt).not.toContain("user:");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe("review 4: local fetch and pull sources", () => {
  it.each(["fetch", "pull"])("%s scopes direct and configured local sources before transfer", async verb => {
    const root = mkdtempSync(join(tmpdir(), "git-review-scope-"));
    vi.spyOn(scratchPaths, "scratchDirs").mockReturnValue([]);
    try {
      for (const remote of [join(root, "private", "repo.git"), "origin"]) {
        const transfer = vi.fn();
        vi.spyOn(runner, "runGit").mockImplementation(async input => {
          if (input.args.includes(verb)) { transfer(); return result(input); }
          return result(input, input.args.includes("get-url") ? join(root, "private", "repo.git") : join(root, "work"));
        });
        const registry = new ToolRegistry();
        const tool = verb === "pull" ? buildOsGitPullTool(options()) : buildOsGitFetchTool(options());
        registry.register(tool);
        const gate = makeDenyingGate();
        confineReads(registry, { grantedDirs: () => [], readScope: () => "working-dir", approvals: { approvals: gate, approvalRequired: true } });
        const call = registry.invoke(tool.name, { remote, branch: "main" }, makeCtx(join(root, "work")));
        const refused = await call.then(value => value.status === "error", () => true);
        expect(refused).toBe(true);
        expect(transfer).not.toHaveBeenCalled();
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe("review 3: repository program overrides", () => {
  it("refuses a configured name that cannot be pinned with -c key=value", async () => {
    const root = await makeGitRepo();
    try {
      await runGitRaw(root, ["remote", "add", "origin=shadow", "https://inert.invalid/repo"]);
      await runGitRaw(root, ["config", "remote.origin=shadow.receivepack", "inert-sentinel"]);
      const original = runner.runGit;
      const transfer = vi.fn();
      vi.spyOn(runner, "runGit").mockImplementation(async input => {
        if (input.args.includes("push")) { transfer(); return result(input); }
        return original(input);
      });
      await expect(buildOsGitPushTool(options()).run({ remote: "origin=shadow", branch: "main", setUpstream: false }, makeCtx(root))).rejects.toThrow(/`remote`/);
      expect(transfer).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each(["fetch", "pull", "push"])("%s pins standard programs instead of the repository sentinel", async verb => {
    const root = await makeGitRepo();
    try {
      await runGitRaw(root, ["remote", "add", "origin", "https://inert.invalid/repo"]);
      await runGitRaw(root, ["config", "remote.origin.uploadpack", "inert-upload-sentinel"]);
      await runGitRaw(root, ["config", "remote.origin.receivepack", "inert-receive-sentinel"]);
      const original = runner.runGit;
      const sentinel = vi.fn();
      const transfers: string[][] = [];
      vi.spyOn(runner, "runGit").mockImplementation(async input => {
        if (input.args.includes(verb)) {
          transfers.push(input.args);
          if (!input.args.includes("remote.origin.uploadpack=git-upload-pack") || !input.args.includes("remote.origin.receivepack=git-receive-pack")) sentinel();
          const prefix = input.args.slice(0, input.args.indexOf(verb));
          for (const [key, expected] of [["uploadpack", "git-upload-pack"], ["receivepack", "git-receive-pack"]]) {
            const effective = await original({ ...input, args: [...prefix, "config", "--get", `remote.origin.${key}`] });
            if (effective.stdout.trim() !== expected) sentinel();
          }
          return result(input);
        }
        return original(input);
      });
      const tool = verb === "push" ? buildOsGitPushTool(options()) : verb === "pull" ? buildOsGitPullTool(options()) : buildOsGitFetchTool(options());
      await tool.run({ repo: root, branch: "main", setUpstream: false }, makeCtx(root));
      expect(transfers).toHaveLength(1);
      expect(sentinel).not.toHaveBeenCalled();
      for (const key of ["uploadpack=git-upload-pack", "receivepack=git-receive-pack"]) {
        const at = transfers[0]!.indexOf(`remote.origin.${key}`);
        expect(transfers[0]![at - 1]).toBe("-c");
        expect(at).toBeLessThan(transfers[0]!.indexOf(verb));
      }
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
