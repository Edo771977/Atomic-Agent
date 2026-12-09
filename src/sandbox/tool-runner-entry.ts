import { cleanupPrivateCache } from "./sandbox-private-cache.js";
import { spawnWithFilter } from "./command-job-spawn.js";
import { unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readProcessTable } from "./tool-process-identity.js";
import { linuxRunnerHasChildren } from "./tool-runner-lifetime.js";
import { writeToolRunnerRecord, type ToolRunnerRecord } from "./tool-runner-registry.js";
import type { ToolRunnerPayload } from "./tool-runner.js";
import { watchToolRunnerOwner } from "./tool-runner-owner.js";

/** Internal entry. All launch configuration comes from the host, never model args. */
export async function runToolRunner(payload: ToolRunnerPayload): Promise<void> {
  const unwatchOwner = payload.killOnOwnerExit ? watchToolRunnerOwner() : undefined;
  const windows = process.platform === "win32";
  // Source-mode loaders may already own a compiler helper. It is part of the
  // trusted runner, not a command descendant whose completion we must await.
  const paths: string[] = [];
  let canCleanup = true; // No command has started yet.
  const recordError = (error: Error): void => {
    writeFileSync(join(payload.stateDir, "tool-runners", `${payload.executionId}.error.json`), JSON.stringify({ code: (error as NodeJS.ErrnoException).code, message: error.message }), { mode: 0o600, flag: "wx" });
  };
  try {
    const initialTable = windows ? undefined : readProcessTable();
    const initialChildren = new Set([...(initialTable?.values() ?? [])].filter(p => p.ppid === process.pid).map(p => `${p.pid}:${p.startTime}`));
    if (!windows) {
      const identity = initialTable?.get(process.pid);
      if (!identity) throw new Error("Cannot establish the runner's process start time");
      const record: ToolRunnerRecord = {
        version: 1, ...identity, executionId: payload.executionId, stateDir: payload.stateDir, endpoint: payload.endpoint ?? "",
        policyEnv: Object.fromEntries(Object.entries(payload.env).filter(([key, value]) => key.startsWith("ATOMIC_AGENT_POLICY_") && typeof value === "string")) as Record<string, string>,
      };
      for (const dir of new Set([join(payload.stateDir, "tool-runners"), payload.discoveryDir])) paths.push(writeToolRunnerRecord(dir, record));
    }
    let child: ReturnType<typeof spawnWithFilter>;
    try { child = spawnWithFilter(payload.command, payload.args, {
      ...(payload.seccompFilter === undefined ? {} : { fd3Input: Buffer.from(payload.seccompFilter, "base64") }),
      cwd: payload.cwd, env: payload.env, stdio: "inherit", windowsHide: true,
      ...(payload.shell ? { shell: payload.shell } : {}),
      ...(payload.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    }); } catch (error) { recordError(error as Error); throw error; }
    canCleanup = false;
    if (child.pid !== undefined) {
      try {
        writeFileSync(join(payload.stateDir, "tool-runners", `${payload.executionId}.command.json`), JSON.stringify({ pid: child.pid }), { flag: "wx", mode: 0o600 });
      } catch { /* display-only metadata; the runner's identity record is already established */ }
    }
    const result = await new Promise<number>((resolve, reject) => {
      child.on("error", error => {
        if (child.pid === undefined) canCleanup = true;
        recordError(error);
        reject(error);
      });
      child.on("exit", (code, signal) => resolve(code ?? (signal ? 128 : 1)));
    });
    if (!windows) {
      // A subreaper adopts orphaned grandchildren even after setsid/double fork.
      // Keep its attestation live until the last non-zombie descendant exits.
      for (;;) {
        let descendantsRemain = true;
        try {
          descendantsRemain = [...readProcessTable().values()].some(p => p.pid !== process.pid && !initialChildren.has(`${p.pid}:${p.startTime}`) &&
            (p.ppid === process.pid || p.group === String(process.pid) || p.session === String(process.pid))) ||
            (process.platform === "linux" && linuxRunnerHasChildren(initialChildren));
        } catch (error) {
          if (process.platform !== "linux") throw error;
          // An unavailable Linux census is not proof of completion.
        }
        if (!descendantsRemain) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    canCleanup = !windows;
    process.exitCode = result;
  } finally {
    unwatchOwner?.();
    // Windows' outer job owner removes records after the last member exits.
    if (!windows) for (const path of paths) { try { unlinkSync(path); } catch { /* stale records fail liveness */ } }
    if (canCleanup && payload.privateCache) cleanupPrivateCache(payload.privateCache);
  }
}
