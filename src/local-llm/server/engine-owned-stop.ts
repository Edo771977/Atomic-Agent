import { execSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { removeEnginePidFiles } from "./engine-pid-identity.js";
import { waitForProcessRelease } from "./process-release.js";

function waitForChildExit(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => {
    const finish = () => { clearTimeout(timer); child.removeListener("exit", finish); resolve(); };
    const timer = setTimeout(finish, timeoutMs);
    child.once("exit", finish);
  });
}

export async function stopOwnedEngineChild(child: ChildProcess, pidPath: string, port: number | null, timeoutMs: number): Promise<void> {
  const pid = child.pid!;
  if (child.exitCode === null && child.signalCode === null) {
    if (process.platform === "win32") {
      try { execSync(`taskkill /PID ${pid} /T /F`, { timeout: 5000, stdio: "ignore", windowsHide: true }); }
      catch { /* refusal or already exited: retain tracking if it still lives */ }
      // taskkill is synchronous: libuv may not have delivered the child's exit
      // yet, even though the OS PID and listening socket are already gone.
      await waitForChildExit(child, timeoutMs);
      await waitForProcessRelease(pid, port, { timeoutMs });
    } else {
      try { child.kill("SIGTERM"); } catch { /* exited meanwhile */ }
      await waitForProcessRelease(pid, port, { timeoutMs });
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill("SIGKILL"); } catch { /* exited meanwhile */ }
        await waitForProcessRelease(pid, port, { timeoutMs });
      }
    }
  }
  if (child.exitCode !== null || child.signalCode !== null) removeEnginePidFiles(pidPath, pid);
}

