import { afterEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { ToolRegistry, type ToolDefinition } from "../../tool-registry.js";
import { confineReads } from "../../read-scope/index.js";
import * as scratchPaths from "../../read-scope/scratch-paths.js";
import { createEgressGuard } from "../../tool-egress.js";
import { makeProviderPolicy } from "../../../config/project-constraint-match.js";
import * as git from "./index.js";
import * as runner from "./git-runner.js";
import { makeApprovingGate, makeDenyingGate, makeCtx } from "./test-helpers.js";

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
  "\nHEAD", "HEAD\r", "\n", "\r",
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
          // -m consumes a message value: line breaks are ordinary content.
          if (field === "message" && /[\r\n]/.test(value) && value.trim().length > 0) continue;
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
    expect(names).toEqual(exported.map(([name, value]) => name.startsWith("build") ? (value as (config: typeof options) => ToolDefinition)(options).name : (value as ToolDefinition).name).sort());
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

  it("validates the inferred push branch before using it in an upstream probe", async () => {
    const run = vi.spyOn(runner, "runGit").mockImplementation(async input => ({
      repoRoot: process.cwd(), command: "fake-git", args: input.args, exitCode: 0,
      signal: null, stdout: "--exec=secret\n", stderr: "", durationMs: 0,
      timedOut: false, truncated: false, inputTruncated: false,
    }));
    const message = await refusal(git.buildOsGitPushTool(options), {});
    expect(message).toContain("`branch`");
    expect(message).not.toContain("secret");
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]![0].args).toEqual(["symbolic-ref", "--short", "-q", "HEAD"]);
  });
});

describe("operand validation preserves dispatch boundaries", () => {
  it.each(["fetch", "pull", "push", "clone"])("B1 egress still refuses %s before any Git execution", async verb => {
    const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("FAKE GIT EXECUTED"));
    const guard = createEgressGuard({ policyForSession: () => makeProviderPolicy({ key: process.cwd(), allowedProviders: ["local-llama"], allowedEgress: [], matchedDir: process.cwd() }) });
    const registry = new ToolRegistry({ dispatchGuard: guard });
    const [tool, args] = tools.find(([tool]) => tool.name === `os.git.${verb}`)!;
    registry.register(tool);
    await expect(registry.invoke(tool.name, args, makeCtx(process.cwd()))).rejects.toThrow("would send content off this machine");
    expect(run).not.toHaveBeenCalled();
  });

  it("read scope still checks a legitimate pathspec before Git", async () => {
    vi.spyOn(scratchPaths, "scratchDirs").mockReturnValue([]);
    const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("FAKE GIT EXECUTED"));
    const registry = new ToolRegistry();
    registry.register(git.osGitDiffTool);
    confineReads(registry, { grantedDirs: () => [], readScope: () => "working-dir", approvals: { approvals: makeDenyingGate(), approvalRequired: true } });
    const result = await registry.invoke("os.git.diff", { paths: [resolve(process.cwd(), "../private-input")] }, makeCtx(process.cwd()));
    expect(result.status).toBe("error");
    expect(run).not.toHaveBeenCalled();
  });

  it("protected input/config reads still require their independent approval", async () => {
    const run = vi.spyOn(runner, "runGit").mockRejectedValue(new Error("FAKE GIT EXECUTED"));
    const input = resolve(process.cwd(), "protected-input");
    const registry = new ToolRegistry();
    registry.register(git.osGitBlameTool);
    const gate = makeDenyingGate();
    const request = vi.spyOn(gate, "request");
    confineReads(registry, { grantedDirs: () => [], readScope: () => "unrestricted", approvals: { approvals: gate, approvalRequired: true }, stateSecrets: { stateDir: process.cwd(), files: [input] } });
    await expect(registry.invoke("os.git.blame", { path: input, revision: "HEAD~1" }, makeCtx(process.cwd()))).rejects.toMatchObject({ name: "ApprovalDeniedError" });
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ category: "state_secret" }), expect.anything());
    expect(run).not.toHaveBeenCalled();
  });
});
