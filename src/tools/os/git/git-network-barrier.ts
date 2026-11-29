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
  const option = args[at] === "push" ? "--receive-pack=git-receive-pack" : "--upload-pack=git-upload-pack";
  if (args.includes(option)) return [...args];
  return [...args.slice(0, at + 1), option, ...args.slice(at + 1)];
}

/** This is imposed after caller/operator environment overrides. Local reads are scoped separately. */
export function networkGitEnv(args: readonly string[], env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (gitNetworkVerbIndex(args) < 0) return env;
  return { ...env, GIT_ALLOW_PROTOCOL: "https:http:ssh:git:file" };
}
