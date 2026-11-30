import { spawn } from "node:child_process";
import { unlinkSync } from "node:fs";
import { join } from "node:path";
import { readProcessTable } from "./tool-process-identity.js";
import { writeToolRunnerRecord, type ToolRunnerRecord } from "./tool-runner-registry.js";
import type { ToolRunnerPayload } from "./tool-runner.js";

/** Internal entry. All launch configuration comes from the host, never model args. */
export async function runToolRunner(payload: ToolRunnerPayload): Promise<void> {
  const windows = process.platform === "win32";
  const pid = windows ? process.ppid : process.pid;
  const identity = readProcessTable().get(pid);
  if (!identity) throw new Error("Cannot establish the runner's process start time");
  const record: ToolRunnerRecord = {
    version: 1, pid, startTime: identity.startTime, executionId: payload.executionId,
    stateDir: payload.stateDir, endpoint: payload.endpoint ?? "",
    ...(identity.group === undefined ? {} : { group: identity.group }),
    ...(identity.session === undefined ? {} : { session: identity.session }),
    ...(windows ? { job: `Local\\atag-${payload.executionId}` } : {}),
  };
  const paths: string[] = [];
  try {
    for (const dir of new Set([join(payload.stateDir, "tool-runners"), payload.discoveryDir])) paths.push(writeToolRunnerRecord(dir, record));
    const child = spawn(payload.command, payload.args, {
      cwd: payload.cwd, env: payload.env, stdio: "inherit", windowsHide: true,
      ...(payload.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    });
    const result = await new Promise<number>((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code, signal) => resolve(code ?? (signal ? 128 : 1)));
    });
    if (process.platform === "linux") {
      // A subreaper adopts orphaned grandchildren even after setsid/double fork.
      // Keep its attestation live until the last non-zombie descendant exits.
      while ([...readProcessTable().values()].some(p => p.ppid === process.pid)) await new Promise(resolve => setTimeout(resolve, 50));
    }
    process.exitCode = result;
  } finally {
    // Windows' outer job owner removes records after the last member exits.
    if (!windows) for (const path of paths) { try { unlinkSync(path); } catch { /* stale records fail liveness */ } }
  }
}
