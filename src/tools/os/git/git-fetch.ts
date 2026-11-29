import { gitDestinationDisplay } from "./git-remote-destinations.js";
import { compressToolResult } from "../../../compressor/result-compressor.js";
import type { ToolDefinition } from "../../tool-registry.js";
import {
  FETCH_REPORT_LIMITS,
  NO_PROGRESS,
  shapeFetchReport,
} from "./git-remote-report.js";
import {
  gitFailureResult,
  optionalString,
  refuseWhenRemoteSyncOff,
  requireGitRemoteApproval,
  runGitRemote,
  validateGitRemoteDestinations,
  type GitRemoteToolOptions,
} from "./git-remote-policy.js";
import { requireGitSuccess, runGit } from "./git-runner.js";
import { refuseGitOperands, refuseUnsafeGitTransport } from "./git-arg-guard.js";

const TOOL = "os.git.fetch";
const NETWORK_TIMEOUT_MS = 120_000;

/** Bring remote refs up to date without touching the working tree. */
export function buildOsGitFetchTool(
  options: GitRemoteToolOptions,
): ToolDefinition {
  return {
    name: TOOL,
    description:
      "Fetch from a remote (default: origin; `all: true` for every remote). `prune` drops deleted remote branches. Needs Remote sync on; asks for approval. Does not change the working tree.",
    readonly: false,
    async run(rawArgs, ctx) {
      refuseGitOperands("os.git.fetch", rawArgs, ["repo", "remote"]);
      const repo = optionalString(rawArgs.repo);
      const remote = optionalString(rawArgs.remote) ?? "origin";
      refuseUnsafeGitTransport(TOOL, "remote", remote);
      const all = rawArgs.all === true;
      const prune = rawArgs.prune === true;
      const refused = refuseWhenRemoteSyncOff(TOOL, options, { remote, all });
      if (refused) return refused;

      const root = await runGit({
        repo,
        workingDir: ctx.workingDir,
        args: ["rev-parse", "--show-toplevel"],
        signal: ctx.signal,
        timeoutMs: 5_000,
      });
      requireGitSuccess(TOOL, root);
      const repoRoot = root.stdout.trim();
      const args = ["fetch", NO_PROGRESS];
      if (prune) args.push("--prune");
      if (all) args.push("--all");
      else args.push(remote);
      const remoteUrls = await validateGitRemoteDestinations({ repo: repoRoot, workingDir: ctx.workingDir, signal: ctx.signal, args, checkGitRemoteRead: ctx.checkGitRemoteRead });
      const preview = `git ${args.map(gitDestinationDisplay).join(" ")}\nremote: ${remoteUrls.map(gitDestinationDisplay).join("\nremote: ")}`;
      await requireGitRemoteApproval(
        options,
        {
          sessionId: ctx.sessionId,
          tool: TOOL,
          reason: `fetch ${all ? "all remotes" : gitDestinationDisplay(remote)} in ${repoRoot}`,
          preview,
          affectedResources: [repoRoot, ...remoteUrls],
        },
        ctx.signal,
      );
      const result = await runGitRemote(options, { checkGitRemoteRead: ctx.checkGitRemoteRead, expectedRemoteUrls: remoteUrls,
        sessionId: ctx.sessionId,
        repo: repoRoot,
        workingDir: ctx.workingDir,
        args,
        signal: ctx.signal,
        timeoutMs: NETWORK_TIMEOUT_MS,
      });
      if (result.exitCode !== 0) {
        return gitFailureResult(TOOL, result, { remote, all, prune, repoRoot });
      }
      return compressToolResult(
        {
          tool: TOOL,
          status: "ok",
          output: `${preview}\n${shapeFetchReport(result.stderr)}`,
          details: { remote: all ? null : remote, all, prune, repoRoot },
        },
        FETCH_REPORT_LIMITS,
      );
    },
  };
}
