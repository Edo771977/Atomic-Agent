import { sshBatchEnv } from "./git-credentials.js";

/** Locate the verb after the global options our tools construct. */
export function gitNetworkVerbIndex(args: readonly string[]): number {
  let at = 0;
  while (args[at] === "-c") at += 2;
  return ["fetch", "pull", "push", "clone"].includes(args[at] ?? "") ? at : -1;
}

/** Command options override repository program selection; remote.* -c is multi-valued. */
export function networkGitArgs(args: readonly string[]): string[] {
  const at = gitNetworkVerbIndex(args);
  if (at < 0) return [...args];
  const prefix = args.slice(0, at);
  const recursion = args[at] === "push" ? "push.recurseSubmodules=no" : "fetch.recurseSubmodules=no";
  if (!prefix.some((value, index) => value === "-c" && prefix[index + 1] === recursion)) prefix.push("-c", recursion);
  if (["fetch", "pull"].includes(args[at]!) && (prefix.at(-2) !== "-c" || prefix.at(-1) !== "core.alternateRefsCommand=")) prefix.push("-c", "core.alternateRefsCommand=");
  const option = args[at] === "push" ? "--receive-pack=git-receive-pack" : "--upload-pack=git-upload-pack";
  const end = args.indexOf("--", at + 1);
  const hasOption = args.slice(at + 1, end < 0 ? undefined : end).includes(option);
  return [...prefix, args[at]!, ...(hasOption ? [] : [option]), ...args.slice(at + 1)];
}

/** This is imposed after caller/operator environment overrides. Local reads are scoped separately. */
export function networkGitEnv(args: readonly string[], env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (gitNetworkVerbIndex(args) < 0) return env;
  return { ...env, ...sshBatchEnv(env), GIT_ALLOW_PROTOCOL: "https:http:ssh:git:file", GIT_PROXY_COMMAND: "" };
}

/** Worktree-changing Git children must not inherit repository recursion settings. */
export function nonRecursiveGitArgs(args: readonly string[]): string[] {
  let at = 0;
  while (args[at] === "-c") at += 2;
  const verb = args[at];
  if (!["pull", "checkout", "reset", "restore", "merge", "rebase"].includes(verb ?? "")) return [...args];
  const prefix = args.slice(0, at);
  if (!prefix.some((value, index) => value === "-c" && prefix[index + 1] === "submodule.recurse=false")) prefix.push("-c", "submodule.recurse=false");
  const option = ["pull", "checkout", "reset", "restore"].includes(verb!) ? "--no-recurse-submodules" : undefined;
  return [...prefix, verb!, ...(option && !args.slice(at + 1, args.indexOf("--", at + 1) < 0 ? undefined : args.indexOf("--", at + 1)).includes(option) ? [option] : []), ...args.slice(at + 1)];
}
