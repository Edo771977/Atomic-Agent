import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOsGitCloneTool } from "./git-clone.js";
import { buildOsGitFetchTool } from "./git-fetch.js";
import { buildOsGitPullTool } from "./git-pull.js";
import { buildOsGitPushTool } from "./git-push.js";
import * as runner from "./git-runner.js";
import { gitTestMetadataProbe, makeApprovingGate, makeCtx } from "./test-helpers.js";

afterEach(() => vi.restoreAllMocks());

describe("resolved Git destinations retain transport checks with URL-data guard off", () => {
  it.each(["fetch", "pull", "push", "clone", "fetch-all"])("%s refuses a configured/helper or rewritten URL before transport", async kind => {
    const root = mkdtempSync(join(tmpdir(), "git-transport-guard-"));
    try {
      const options = { approvals: makeApprovingGate(), approvalRequired: true, isRemoteSyncEnabled: () => true, env: {}, urlDataGuard: "off" as const };
      const tool = kind === "clone" ? buildOsGitCloneTool(options) : kind === "pull" ? buildOsGitPullTool(options) : kind === "push" ? buildOsGitPushTool(options) : buildOsGitFetchTool(options);
      for (const url of ["ext::secret", "fd::secret", "file:///outside/secret", "--upload-pack=secret"]) {
        const calls: string[][] = [];
        vi.spyOn(runner, "runGit").mockImplementation(async input => {
        const metadata = gitTestMetadataProbe(input);
        if (metadata !== undefined) return metadata;
          const args = input.args;
          calls.push(args);
          const stdout = args.includes("get-url") || args.includes("--get-url") ? url : args.length === 1 && args[0] === "remote" ? "origin\nsecond\n" : root;
          return { repoRoot: root, command: "fake-git", args, exitCode: 0, signal: null, stdout, stderr: "", durationMs: 0, timedOut: false, truncated: false, inputTruncated: false };
        });
        const result = await tool.run({ url: "alias:repo", dest: join(root, "new"), branch: "main", all: kind === "fetch-all", setUpstream: false }, makeCtx(root)).then(
          result => result.summary,
          (error: Error) => error.message,
        );
        expect(result).toMatch(/`(?:url|remote)`/);
        expect(result).not.toContain("secret");
        expect(calls.some(args => /^(?:fetch|pull|push|clone)$/.test(args[0] ?? ""))).toBe(false);
        vi.restoreAllMocks();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
