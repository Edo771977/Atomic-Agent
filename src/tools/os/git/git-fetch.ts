import { authorizeGitPolicyMutation } from "./git-mutation-approval.js";
import { fetchAllGitRemotes, gitDestinationDisplay } from "./git-remote-destinations.js";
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
import { requireGitSuccess, runGit, type GitRunResult } from "./git-runner.js";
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
      const displayedRemote = gitDestinationDisplay(remote);
      refuseUnsafeGitTransport(TOOL, "remote", remote);
      const all = rawArgs.all === true;
      const prune = rawArgs.prune === true;
      const refused = refuseWhenRemoteSyncOff(TOOL, options, { remote: displayedRemote, all });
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
      const probe = { repo: repoRoot, workingDir: ctx.workingDir, signal: ctx.signal };
      const remotes = all ? await fetchAllGitRemotes({ ...probe, args: [] }) : [remote];
      const prepared: { name: string; args: string[]; urls: string[] }[] = [];
      for (const name of remotes) {
        const args = ["fetch", NO_PROGRESS, ...(prune ? ["--prune"] : []), name];
        const urls = await validateGitRemoteDestinations({ ...probe, args, checkGitRemoteRead: ctx.checkGitRemoteRead });
        prepared.push({ name, args, urls });
      }
      if (!prepared.length) return compressToolResult({ tool: TOOL, status: "ok", output: "No eligible Git fetch remotes", details: { all, prune, repoRoot, remote: null } });
      await authorizeGitPolicyMutation(options, TOOL, repoRoot, [], ctx);
      const remoteUrls = [...new Set(prepared.flatMap(item => item.urls))];
      const hiddenDestinations = [...new Set([remote, ...remotes, ...remoteUrls])]
        .map(value => [value, gitDestinationDisplay(value)] as const)
        .filter(([value, display]) => value !== display).sort(([a], [b]) => b.length - a.length);
      const displayOutput = (value: string): string => hiddenDestinations.reduce((text, [url, display]) => text.replaceAll(url, display), value);
      const preview = prepared.map(item => `git ${item.args.map(gitDestinationDisplay).join(" ")}`).join("\n") + `\nremote: ${remoteUrls.map(gitDestinationDisplay).join("\nremote: ")}`;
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
      // Revalidate the entire prepared set after approval, before its first transfer.
      for (const item of prepared) await validateGitRemoteDestinations({ ...probe, args: item.args,
        expectedRemoteUrls: item.urls, checkGitRemoteRead: ctx.checkGitRemoteRead });
      const reports: string[] = [];
      let reportChars = 0, firstFailure: GitRunResult | undefined;
      const failures: { remote: string; exitCode: number | null; timedOut: boolean }[] = [];
      for (const item of prepared) {
        const transferred = await runGitRemote(options, { ...probe, checkGitRemoteRead: ctx.checkGitRemoteRead,
          expectedRemoteUrls: item.urls, sessionId: ctx.sessionId, args: item.args, timeoutMs: NETWORK_TIMEOUT_MS });
        const result = { ...transferred, stdout: displayOutput(transferred.stdout), stderr: displayOutput(transferred.stderr) };
        if (result.exitCode !== 0) {
          firstFailure ??= result;
          failures.push({ remote: gitDestinationDisplay(item.name), exitCode: result.exitCode, timedOut: result.timedOut });
        }
        const report = (all ? `${gitDestinationDisplay(item.name)}:\n${result.stderr}` : result.stderr).slice(0, Math.max(0, 64 * 1024 - reportChars));
        reports.push(report); reportChars += report.length;
      }
      if (firstFailure) return gitFailureResult(TOOL, { ...firstFailure, exitCode: firstFailure.exitCode ?? 1, stderr: reports.join("\n") }, { remote: displayedRemote, all, prune, repoRoot, failures });
      return compressToolResult(
        {
          tool: TOOL,
          status: "ok",
          output: `${preview}\n${shapeFetchReport(reports.join("\n"))}`,
          details: { remote: all ? null : displayedRemote, all, prune, repoRoot },
        },
        FETCH_REPORT_LIMITS,
      );
    },
  };
}
