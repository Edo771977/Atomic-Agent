import { spawnWithFilter } from "./command-job-spawn.js";
import type { ChildProcessWithoutNullStreams, SpawnOptions as ChildSpawnOptions } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { inheritedPolicyStateDir } from "../config/org-policy-paths.js";
import { currentToolExecution } from "../approval/tool-execution-context.js";
import { startToolConsentChannel } from "../http/tool-consent-channel.js";
import { AGENT_TOOL_CHILD_ENV } from "./command-env.js";
import { spawnToolRunner } from "./tool-runner.js";
import { toolRunnerDiscoveryDir } from "./tool-runner-registry.js";
import { join } from "node:path";
import { cleanupPrivateCache, type PrivateCacheLease } from "./sandbox-private-cache.js";

type SpawnOptions = ChildSpawnOptions & { privateCache?: PrivateCacheLease };

/** The shared spawn seam, after the existing textual and OS sandbox guards. */
export function spawnAttestedCommand(command: string, args: string[], options: SpawnOptions & { fd3Input?: Buffer; killOnOwnerExit?: boolean }): ChildProcessWithoutNullStreams {
  const env = options.env ?? process.env;
  if (!Object.keys(env).some(name => name.toUpperCase() === AGENT_TOOL_CHILD_ENV)) {
    if (options.privateCache) { cleanupPrivateCache(options.privateCache); throw new Error("Private cache requires an attested command."); }
    return spawnWithFilter(command, args, options);
  }
  const context = currentToolExecution();
  const stateDir = context?.stateDir ?? inheritedPolicyStateDir(process.env);
  const discoveryDir = context?.discoveryDir ?? toolRunnerDiscoveryDir();
  const executionId = randomBytes(16).toString("hex");
  const grant = context === undefined ? undefined : { ...context, explicitCredits: context.explicitCredits };
  if (context) context.explicitCredits = 0;
  const channel = grant === undefined ? undefined : startToolConsentChannel({
    executionId, context: grant, stateDir, registryDirs: [discoveryDir, join(stateDir, "tool-runners")],
  });
  const child = spawnToolRunner(command, args, {
    ...(options.killOnOwnerExit ? { killOnOwnerExit: true } : {}),
    ...(options.fd3Input === undefined ? {} : { seccompFilter: options.fd3Input.toString("base64") }),
    cwd: String(options.cwd), env, stateDir, discoveryDir, executionId, endpoint: channel?.endpoint,
    ...(options.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    ...(options.shell ? { shell: options.shell } : {}),
    privateCache: options.privateCache,
  }) as ChildProcessWithoutNullStreams;
  child.once("close", () => {
    channel?.close();
    const statusPath = join(stateDir, "tool-runners", `${executionId}.error.json`);
    try {
      const status = JSON.parse(readFileSync(statusPath, "utf8")) as { message?: string; code?: string };
      unlinkSync(statusPath);
      const error = new Error(status.message ?? "Tool command could not start") as NodeJS.ErrnoException;
      error.code = status.code;
      child.emit("error", error);
    } catch { /* ordinary command completion has no startup error */ }
  });
  child.once("error", () => channel?.close());
  if (Array.isArray(options.stdio) && options.stdio[0] === "ignore") child.stdin.end();
  return child;
}
