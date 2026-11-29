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

/** Repository-defined remote programs must not select an executable. */
export async function standardGitRemoteArgs(run: Omit<GitRunOptions, "env">): Promise<string[]> {
  if (!["fetch", "pull", "push"].includes(run.args[0] ?? "")) return run.args;
  let remotes = [run.args.find((arg, index) => index > 0 && !arg.startsWith("-")) ?? "origin"];
  if (run.args.includes("--all")) {
    const listed = await runGit({ ...run, args: ["remote"] });
    if (listed.exitCode !== 0 || listed.timedOut || listed.truncated) throw new Error("Cannot inspect complete Git remotes for standard programs");
    remotes = listed.stdout.split(/\r?\n/).filter(Boolean);
  }
  const config: string[] = [];
  for (const remote of remotes) {
    refuseOptionLike(`os.git.${run.args[0]}`, "remote", remote);
    // -c splits on the first '='. Anonymous URLs containing query '='
    // have no matching remote config; a configured name must fail closed.
    if (remote.includes("=")) {
      const listed = await runGit({ ...run, args: ["remote"] });
      if (listed.exitCode !== 0 || listed.timedOut || listed.truncated) throw new Error("Cannot inspect complete Git remotes for standard programs");
      if (listed.stdout.split(/\r?\n/).includes(remote)) throw new Error(`os.git.${run.args[0]}: \`remote\` cannot pin standard Git programs`);
      continue;
    }
    config.push("-c", `remote.${remote}.uploadpack=git-upload-pack`, "-c", `remote.${remote}.receivepack=git-receive-pack`);
  }
  return [...config, ...run.args];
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
      // Git accepts repository paths, SSH URLs and insteadOf aliases as
      // operands too. --get-url resolves those without contacting a server;
      // a missing name retains Git's ordinary eventual error.
      if (configured.exitCode === 0) urls.push(...configured.stdout.split(/\r?\n/).map(value => value.trim()).filter(Boolean));
      else urls.push(...await inspect(["ls-remote", "--get-url", "--", remote]));
    }
  }
  return [...new Set(urls)];
}
