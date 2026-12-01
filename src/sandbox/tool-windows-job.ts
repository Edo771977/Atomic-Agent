import { execFileSync } from "node:child_process";
import { dirname, join, win32 } from "node:path";
import { userInfo } from "node:os";
import { WINDOWS_JOB_API } from "./tool-windows-job-api.js";
export { WINDOWS_JOB_API } from "./tool-windows-job-api.js";

/** Fixed system executable: neither PATH nor the command's environment selects it. */
export function powershellPath(): string {
  // Pure Node cannot query GetWindowsDirectoryW. Refuse non-default system
  // roots instead of letting a modified environment choose our identity probe.
  return win32.join("C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}
export function windowsProbeEnv(): NodeJS.ProcessEnv {
  const home = userInfo().homedir;
  const temp = win32.join(home, "AppData", "Local", "Temp");
  return { SystemRoot: "C:\\Windows", windir: "C:\\Windows", USERPROFILE: home,
    TEMP: temp, TMP: temp, PATH: "C:\\Windows\\System32", PSModulePath: join(dirname(powershellPath()), "Modules") };
}
export function runWindowsProbe(script: string): string {
  // Match the runner's direct trusted script transport. EncodedCommand can
  // return an empty result from a detached caller. Data remains validated IDs
  // or base64 paths; this never interpolates shell command argv/environment.
  return execFileSync(powershellPath(), ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: 15_000, maxBuffer: 8 * 1024 * 1024,
      env: windowsProbeEnv(), stdio: ["ignore", "pipe", "pipe"] });
}
export function isProcessInToolJob(pid: number, job: string): boolean {
  if (!Number.isSafeInteger(pid) || !/^Local\\atag-[a-f0-9]{32}$/.test(job)) return false;
  const result = runWindowsProbe(`$ErrorActionPreference='Stop'\n${WINDOWS_JOB_API}\nTest-AtomicToolJob ${pid} '${job}'`).trim();
  if (result !== "True" && result !== "False") throw new Error("Tool job membership is indeterminate");
  return result === "True";
}
