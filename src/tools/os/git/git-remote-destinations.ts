import { networkGitArgs } from "./git-network-barrier.js";
import { runGit, type GitRunOptions } from "./git-runner.js";
import { refuseOptionLike } from "./git-arg-guard.js";

/** Display destinations without credentials; policy and transfer keep the original URL. */
export function gitDestinationDisplay(value: string): string {
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return value;
    url.username = "";
    url.password = "";
    return url.href;
  } catch {
    return value.replace(/^[^/@\s]+@(?=[^/]+:)/, "");
  }
}

/** Shared command-line barrier, also enforced by the subprocess runner. */
export async function standardGitRemoteArgs(run: Omit<GitRunOptions, "env">): Promise<string[]> {
  return networkGitArgs(run.args);
}

async function refuseRemoteVcs(run: Omit<GitRunOptions, "env">, remote: string): Promise<void> {
  const configured = await runGit({ ...run, args: ["config", "--get-all", `remote.${remote}.vcs`] });
  if (configured.timedOut || configured.truncated || configured.exitCode !== 0 && configured.exitCode !== 1) throw new Error("Cannot inspect Git remote vcs configuration");
  if (configured.exitCode === 0) throw new Error(`os.git.${run.args[0]}: \`remote\` has a refused vcs override`);
}

/** Read-only URL resolution, including configured insteadOf rewrites, never a network probe. */
export async function remotePolicyUrls(run: Omit<GitRunOptions, "env">): Promise<string[]> {
  const inspect = async (args: string[]): Promise<string[]> => {
    const result = await runGit({ ...run, args });
    if (result.exitCode !== 0 || result.timedOut || result.truncated) throw new Error("Cannot inspect complete Git destinations for organization policy");
    return result.stdout.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  };
  const verb = run.args[0];
  if (verb === "clone") {
    await refuseRemoteVcs(run, "origin");
    const at = run.args.indexOf("--");
    const url = at === -1 ? undefined : run.args[at + 1];
    if (url === undefined) throw new Error("Cannot inspect Git clone destination for organization policy");
    return inspect(["ls-remote", "--get-url", "--", url]);
  }
  if (verb !== "fetch" && verb !== "pull" && verb !== "push") return [];
  const remotes = run.args.includes("--all") ? await inspect(["remote"]) : [run.args.find((arg, index) => index > 0 && !arg.startsWith("-")) ?? "origin"];
  const urls: string[] = [];
  for (const remote of remotes) {
    refuseOptionLike(`os.git.${verb}`, "remote", remote);
    if (verb !== "push" && /^https?:\/\//i.test(remote)) urls.push(...await inspect(["ls-remote", "--get-url", "--", remote]));
    else {
      const configured = await runGit({ ...run, args: ["remote", "get-url", ...(verb === "push" ? ["--push"] : []), "--all", remote] });
      if (configured.timedOut || configured.truncated) throw new Error("Cannot inspect complete Git destinations for organization policy");
      if (verb === "push" && configured.exitCode !== 0) throw new Error("os.git.push: `remote` is not configured");
      if (configured.exitCode === 0) await refuseRemoteVcs(run, remote);
      // Git accepts repository paths, SSH URLs and insteadOf aliases as
      // operands too. --get-url resolves those without contacting a server;
      // a missing name retains Git's ordinary eventual error.
      if (configured.exitCode === 0) urls.push(...configured.stdout.split(/\r?\n/).map(value => value.trim()).filter(Boolean));
      else urls.push(...await inspect(["ls-remote", "--get-url", "--", remote]));
    }
  }
  return [...new Set(urls)];
}
