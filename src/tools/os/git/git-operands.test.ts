import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolDefinition } from "../../tool-registry.js";
import * as git from "./index.js";
import * as runner from "./git-runner.js";
import { makeApprovingGate, makeCtx } from "./test-helpers.js";

const options = { approvals: makeApprovingGate(), approvalRequired: true, isRemoteSyncEnabled: () => true, env: {} };
const tools: Array<[ToolDefinition, Record<string, unknown>, string[]]> = [
  [git.osGitStatusTool, {}, ["repo"]],
  [git.osGitBranchTool, {}, ["repo", "contains"]],
  [git.osGitBlameTool, { path: "a" }, ["repo", "path", "revision"]],
  [git.osGitDiffTool, {}, ["repo", "revisionRange", "paths"]],
  [git.osGitLogTool, {}, ["repo", "revisionRange", "path"]],
  [git.osGitShowTool, {}, ["repo", "revision"]],
  [git.buildOsGitAddTool(options), { paths: ["a"] }, ["repo", "paths"]],
  [git.buildOsGitCheckoutTool(options), { branch: "feature", create: true }, ["repo", "branch", "startPoint"]],
  [git.buildOsGitCommitTool(options), { message: "commit" }, ["repo", "message", "paths"]],
  [git.buildOsGitInitTool(options), {}, ["path", "initialBranch", "userName", "userEmail"]],
  [git.buildOsGitPushTool(options), { branch: "main" }, ["repo", "remote", "branch"]],
  [git.buildOsGitFetchTool(options), {}, ["repo", "remote"]],
  [git.buildOsGitPullTool(options), {}, ["repo", "remote", "branch"]],
  [git.buildOsGitCloneTool(options), { url: "https://example.test/repo" }, ["url", "dest", "branch"]],
  [git.buildOsGitRemoteTool(options), { action: "add", name: "origin", url: "https://example.test/repo" }, ["repo", "name", "url"]],
];
const badValues = [
  "--output=secret", "--upload-pack=secret", "--receive-pack=secret", "--exec=secret",
  "--config=secret", "-c core.sshCommand=secret", "--no-index", "--contents=secret",
  "--git-dir=secret", "--work-tree=secret", " --output=secret", "-x", "--foo", "--",
  "\u2212output=secret", "\u2013output=secret", "a\0secret", "a\nsecret", "a\rsecret",
  "\nHEAD", "HEAD\r",
];

afterEach(() => vi.restoreAllMocks());

async function refusal(tool: ToolDefinition, args: Record<string, unknown>): Promise<string> {
  try {
    const result = await tool.run(args, makeCtx(process.cwd()));
    expect(result.status).toBe("error");
    return result.summary;
  } catch (error) {
    return (error as Error).message;
  }
}

describe("all Git operands are checked before even a repository probe", () => {
  for (const [tool, valid, fields] of tools) {
    for (const field of fields) {
      it(`${tool.name} checks ${field} without executing git or asking`, async () => {
        const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("FAKE GIT EXECUTED"));
        const approve = vi.spyOn(options.approvals, "request");
        for (const value of badValues) {
          const args = { ...valid, [field]: field === "paths" ? [value] : value };
          const message = await refusal(tool, args);
          expect(message, `${field}: ${JSON.stringify(value)}`).toContain(`\`${field}\``);
          expect(message).not.toContain("secret");
          expect(run).not.toHaveBeenCalled();
          expect(approve).not.toHaveBeenCalled();
        }
      });
    }
  }

  it("covers every exported Git tool, including future additions", () => {
    const names = tools.map(([tool]) => tool.name).sort();
    const exported = Object.entries(git).filter(([name]) => /^(?:osGit.*Tool|buildOsGit.*Tool)$/.test(name));
    expect(names).toEqual(exported.map(([name, value]) => name.startsWith("build") ? (value as (options: typeof options) => ToolDefinition)(options).name : (value as ToolDefinition).name).sort());
  });

  it.each(["ext::secret", "fd::secret", "file:///outside/secret.git"])("refuses unsafe direct transport %s before Git", async value => {
    const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("FAKE GIT EXECUTED"));
    for (const [tool, valid] of tools.filter(([tool]) => /\.(fetch|pull|push|clone|remote)$/.test(tool.name))) {
      const field = /\.(clone|remote)$/.test(tool.name) ? "url" : "remote";
      const message = await refusal(tool, { ...valid, [field]: value });
      expect(message).toContain(`\`${field}\``);
      expect(message).not.toContain("secret");
      expect(run).not.toHaveBeenCalled();
    }
  });

  it("does not echo a rejected credential-bearing URL", async () => {
    const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("FAKE GIT EXECUTED"));
    const tool = git.buildOsGitCloneTool(options);
    expect(await refusal(tool, { url: " --config=https://user:secret@example.test" })).toBe(
      "os.git.clone: `url` must not start with '-' (git would read it as an option)",
    );
    expect(run).not.toHaveBeenCalled();
  });
});
