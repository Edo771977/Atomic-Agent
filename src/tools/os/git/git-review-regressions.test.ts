import { afterEach, describe, expect, it, vi } from "vitest";
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOsGitPushTool } from "./git-push.js";
import { runGitRemote } from "./git-remote-policy.js";
import * as runner from "./git-runner.js";
import { makeApprovingGate, makeCtx, makeGitRepo, runGitRaw } from "./test-helpers.js";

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
