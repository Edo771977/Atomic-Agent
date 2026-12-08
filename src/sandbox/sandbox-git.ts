import { getConfig, getStateSecretPaths, resolveStateDir } from "../config/index.js";
import { runCommand } from "./command-runner.js";
import { prepareOsSandboxEnv, buildOsSandboxPolicy, formatSandboxUnavailable, readOsSandboxSettings, wrapWithOsSandbox } from "./os-sandbox.js";
import { markAgentToolChild } from "./command-env.js";
import type { PrivateCacheLease } from "./sandbox-private-cache.js";
import { spawnAttestedCommand } from "./spawn-attested-command.js";
import { spawnWithFilter } from "./command-job-spawn.js";
import type { SpawnOptions } from "node:child_process";

export function sandboxGitArgs(): string[] {
  return readOsSandboxSettings().mode === "workspace" ? [
    "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false",
    "-c", "core.sshCommand=/dev/null", "-c", "credential.helper=",
    "-c", "commit.gpgSign=false", "-c", "tag.gpgSign=false",
    "-c", "gpg.program=/dev/null", "-c", "gpg.ssh.program=/dev/null", "-c", "gpg.x509.program=/dev/null",
  ] : [];
}

export function sandboxGitEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (readOsSandboxSettings().mode !== "workspace") return env;
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/^(?:GIT_SSH(?:_COMMAND|_VARIANT)?|GIT_CONFIG_(?:PARAMETERS|COUNT|KEY_\d+|VALUE_\d+))$/i.test(key)));
}

export function prepareSandboxGit(
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  readOnlyWorkspaceRoots: readonly string[] = [],
  workspaceRoots: readonly string[] = [cwd],
): { command: string; args: string[]; env: NodeJS.ProcessEnv; fd3Input?: Buffer; privateCache?: PrivateCacheLease; attested?: true } {
  if (readOsSandboxSettings().mode !== "workspace") return { command: "git", args: [...args], env };
  const wrapped = wrapWithOsSandbox("git", args, buildOsSandboxPolicy({
    workspaceRoots, readOnlyWorkspaceRoots, gitMetadataWritable: true,
    stateDir: resolveStateDir(), protectedPaths: getStateSecretPaths(getConfig().paths), network: false,
  }), { cwd });
  if (!wrapped.ok) throw new Error(formatSandboxUnavailable(wrapped.reason));
  const prepared = prepareOsSandboxEnv(sandboxGitEnv(env), false, cwd);
  return { ...wrapped, ...prepared, env: markAgentToolChild(prepared.env), attested: true };
}

/** Streaming Git uses the same host-selected attestation and lease as buffered Git. */
export function spawnSandboxGit(args: readonly string[], cwd: string, options: SpawnOptions & { env: NodeJS.ProcessEnv }) {
  const launch = prepareSandboxGit(args, cwd, options.env);
  const spawn = launch.attested ? spawnAttestedCommand : spawnWithFilter;
  return spawn(launch.command, launch.args, { ...options, cwd, env: launch.env, fd3Input: launch.fd3Input, privateCache: launch.privateCache });
}

export function runSandboxGit(
  args: readonly string[],
  options: Parameters<typeof runCommand>[2] & { cwd: string; env: NodeJS.ProcessEnv },
  readOnlyWorkspaceRoots?: readonly string[],
  workspaceRoots?: readonly string[],
): ReturnType<typeof runCommand> {
  const launch = prepareSandboxGit(args, options.cwd, options.env, readOnlyWorkspaceRoots, workspaceRoots);
  return runCommand(launch.command, launch.args, { ...options, attested: launch.attested === true, env: launch.env, fd3Input: launch.fd3Input, privateCache: launch.privateCache });
}
