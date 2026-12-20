import { execFile, spawn } from "node:child_process";
import { join } from "node:path";
import type { ProcessResult, RunProcess } from "../../audio/run-process.js";

/** Same argv/result contract as run-process, with owned tree termination and a
 * smaller raw capture bound. The legacy runner's behavior stays unchanged. */
export const runMediaProcess = (cmd: string, args: readonly string[], options: Parameters<RunProcess>[2] & { cwd?: string; env?: NodeJS.ProcessEnv; requireLanguages?: boolean; input?: Buffer }): Promise<ProcessResult> => new Promise(resolve => {
  const stopped = (): ProcessResult => ({ code: null, stdout: "", stderr: "", error: "Elaborazione locale interrotta." });
  if (options.signal.aborted) { resolve(stopped()); return; }
  const child = spawn(cmd, [...args], { shell: false, ...(options.env ? { env: options.env } : {}), windowsHide: true, cwd: options.cwd, detached: process.platform !== "win32", stdio: [options.input ? "pipe" : "ignore", "pipe", "pipe"] });
  let stopping = false, size = 0, closed = false, settled = false;
  let closeGrace: ReturnType<typeof setTimeout> | undefined;
  let treeStopped: Promise<void> = Promise.resolve();
  const stdout: Buffer[] = [], stderr: Buffer[] = [];
  const stop = (): void => {
    if (stopping || closed || settled) return; stopping = true; stdout.length = 0; stderr.length = 0;
    // taskkill has at most 5 s; allow one further second for inherited pipes.
    // On POSIX the group kill is synchronous, so only the pipe grace is needed.
    closeGrace = setTimeout(() => { child.stdout!.destroy(); child.stderr!.destroy(); complete(null); }, process.platform === "win32" ? 6000 : 1000);
    if (!child.pid) { child.kill("SIGKILL"); return; }
    if (process.platform === "win32") {
      // Use the system binary, never a project executable found on PATH.
      treeStopped = new Promise<void>(done => {
        execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"],
          { windowsHide: true, timeout: 5000 }, () => { if (!closed) child.kill("SIGKILL"); done(); });
      });
    } else {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  };
  const capture = (dest: Buffer[], chunk: Buffer): void => {
    if (stopping) return; size += chunk.length;
    if (size > 1024 * 1024) { stop(); return; } dest.push(Buffer.from(chunk));
  };
  child.stdout!.on("data", (chunk: Buffer) => capture(stdout, chunk)); child.stderr!.on("data", (chunk: Buffer) => capture(stderr, chunk));
  const timer = setTimeout(stop, options.timeoutMs);
  options.signal.addEventListener("abort", stop, { once: true });
  const complete = (code: number | null): void => {
    if (settled) return; settled = true; clearTimeout(timer); if (closeGrace !== undefined) clearTimeout(closeGrace);
    options.signal.removeEventListener("abort", stop);
    // A partial language load can still exit with code zero. Never echo diagnostics.
    const unavailable = options.requireLanguages && /failed loading language|error opening data file|couldn.t load any languages/i.test(Buffer.concat(stderr).toString("utf8"));
    resolve(stopping || options.signal.aborted || unavailable ? stopped() : { code, stdout: Buffer.concat(stdout).toString("utf8"), stderr: "" });
  };
  const finish = (code: number | null): void => {
    if (closed || settled) return; closed = true; clearTimeout(timer);
    void treeStopped.then(() => complete(code));
  };
  child.on("error", () => { stopping = true; });
  child.on("close", finish);
  if (options.input && child.stdin) {
    child.stdin.on("error", stop);
    child.stdin.end(options.input);
  }
  // Cancellation between the initial check and listener installation also stops.
  if (options.signal.aborted) stop();
});
