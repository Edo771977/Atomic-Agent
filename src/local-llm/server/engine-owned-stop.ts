import type { ChildProcess } from "node:child_process";
import { removeEnginePidFiles } from "./engine-pid-identity.js";
import { waitForProcessRelease } from "./process-release.js";

export async function stopOwnedEngineChild(child: ChildProcess, pidPath: string, port: number | null, timeoutMs: number): Promise<void> {
  const pid = child.pid!;
  try { child.kill("SIGTERM"); } catch { /* exited meanwhile */ }
  await waitForProcessRelease(pid, port, { timeoutMs });
  if (child.exitCode === null && child.signalCode === null) {
    try { child.kill("SIGKILL"); } catch { /* exited meanwhile */ }
    await waitForProcessRelease(pid, port, { timeoutMs });
  }
  if (child.exitCode !== null || child.signalCode !== null) removeEnginePidFiles(pidPath, pid);
}

