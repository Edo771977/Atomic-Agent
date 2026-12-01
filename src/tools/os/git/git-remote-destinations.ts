import { networkGitArgs } from "./git-network-barrier.js";
import { runGit, type GitRunOptions } from "./git-runner.js";
import { refuseOptionLike } from "./git-arg-guard.js";
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { resolveUserPath } from "../expand-home.js";

/** Display destinations without credentials; policy and transfer keep the original URL. */
export function gitDestinationDisplay(value: string): string {
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return value;
    url.username = "";
    url.password = "";
    return url.href;
  } catch {
    return value; // scp username is part of the SSH destination, not URL userinfo.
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

async function refuseRemoteGroup(run: Omit<GitRunOptions, "env">, remote: string): Promise<void> {
  const group = await runGit({ ...run, args: ["config", "--get-all", `remotes.${remote}`] });
  if (group.timedOut || group.truncated) throw new Error("Cannot inspect Git remote groups");
  if (group.exitCode === 0) throw new Error("Git remote group operands are refused; select one configured remote");
}

async function requireLiteralDestination(run: Omit<GitRunOptions, "env">, remote: string): Promise<void> {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(remote) || /^[^/\\]+:/.test(remote) || isAbsolute(remote) || /^[.~]|[/\\]/.test(remote)) return;
  try { await stat(resolveUserPath(remote, run.repo ?? run.workingDir)); return; } catch { /* no bare local path */ }
  throw new Error("Git `remote` must identify a configured remote, URL or local path");
}

/** Enumerate once, without spawning Git's unprotected fetch --all children. */
export async function configuredGitRemotes(run: Omit<GitRunOptions, "env">): Promise<string[]> {
  const result = await runGit({ ...run, args: ["remote"] });
  if (result.exitCode !== 0 || result.timedOut || result.truncated) throw new Error("Cannot inspect complete Git remote list");
  const names = result.stdout.split(/\r?\n/).filter(Boolean);
  for (const name of names) refuseOptionLike("os.git.fetch", "remote", name);
  return names;
}

/** Git's two historical boolean names share one last-value-wins setting. */
export async function fetchAllGitRemotes(run: Omit<GitRunOptions, "env">): Promise<string[]> {
  const eligible: string[] = [];
  for (const name of await configuredGitRemotes(run)) {
    const escaped = [...name].map(char => ".^$*+?()[]{}|\\".includes(char) ? "\\" + char : char).join("");
    const pattern = "^remote\\." + escaped + "\\.(skipfetchall|skipdefaultupdate)$";
    const flags = await runGit({ ...run, args: ["config", "--type=bool", "--get-regexp", pattern] });
    if (flags.timedOut || flags.truncated || flags.exitCode !== 0 && flags.exitCode !== 1) throw new Error("Cannot inspect boolean Git fetch eligibility");
    const rows = flags.stdout.trim().split(/\r?\n/).filter(Boolean);
    const last = rows.at(-1)?.match(/ (true|false)$/)?.[1];
    if (rows.length && last === undefined) throw new Error("Cannot inspect boolean Git fetch eligibility");
    if (last === "true") continue;
    const urls = await runGit({ ...run, args: ["config", "--null", "--get-all", "remote." + name + ".url"] });
    if (urls.timedOut || urls.truncated || urls.exitCode !== 0 && urls.exitCode !== 1) throw new Error("Cannot inspect Git fetch URLs");
    if (urls.exitCode === 1 || !urls.stdout.split("\0").some(Boolean)) continue;
    eligible.push(name);
  }
  return eligible;
}

/** Read-only URL resolution, including configured insteadOf rewrites, never a network probe. */
export async function remotePolicyUrls(run: Omit<GitRunOptions, "env">): Promise<string[]> {
  const inspect = async (args: string[]): Promise<string[]> => {
    const result = await runGit({ ...run, args });
    if (result.exitCode !== 0 || result.timedOut || result.truncated) throw new Error("Cannot inspect complete Git destinations for organization policy");
    return result.stdout.split(/\r?\n/).filter(Boolean);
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
  const remotes = run.args.includes("--all") ? await configuredGitRemotes(run) : [run.args.find((arg, index) => index > 0 && !arg.startsWith("-")) ?? "origin"];
  const urls: string[] = [];
  for (const remote of remotes) {
    refuseOptionLike(`os.git.${verb}`, "remote", remote);
    if (verb === "fetch" || verb === "pull") await refuseRemoteGroup(run, remote);
    {
      const configured = await runGit({ ...run, args: ["remote", "get-url", ...(verb === "push" ? ["--push"] : []), "--all", remote] });
      if (configured.timedOut || configured.truncated) throw new Error("Cannot inspect complete Git destinations for organization policy");
      if (verb === "push" && configured.exitCode !== 0) throw new Error("os.git.push: `remote` is not configured");
      if (configured.exitCode === 0) await refuseRemoteVcs(run, remote);
      // Git accepts repository paths, SSH URLs and insteadOf aliases as
      // operands too. --get-url resolves those without contacting a server;
      // an unknown bare name is refused rather than treated as a group.
      if (configured.exitCode === 0) urls.push(...configured.stdout.split(/\r?\n/).filter(Boolean));
      else {
        await requireLiteralDestination(run, remote);
        urls.push(...await inspect(["ls-remote", "--get-url", "--", remote]));
      }
    }
  }
  return [...new Set(urls)];
}
