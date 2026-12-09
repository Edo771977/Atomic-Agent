import { spawn } from "node:child_process";
export interface CensusCommandResult { pid: number; stdout: string; stderr: string; status: number; error?: Error }
/** Fixed host probes only. Failure, timeout and excessive output never imply absence. */
export function runCacheCensusCommand(binary: string, args: readonly string[]): Promise<CensusCommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [...args], { env: { PATH: "/usr/bin:/bin:/usr/sbin", LC_ALL: "C" }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [], stderr: Buffer[] = []; let bytes = 0, settled = false;
    const fail = () => Error("Cache process census unavailable");
    const finish = (error?: Error, status = 0) => {
      if (settled) return; settled = true; clearTimeout(timer);
      child.stdout.removeListener("data", out); child.stderr.removeListener("data", err);
      if (error) reject(error); else resolve({ pid: child.pid!, status, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") });
    };
    const stop = () => { if (settled) return; try { child.kill("SIGKILL"); } catch { /* Still unknown: never authorize cleanup. */ } finish(fail()); };
    const collect = (target: Buffer[], chunk: Buffer | string) => {
      if (settled) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length; if (bytes > 16 * 1024 * 1024) { stop(); return; } target.push(buffer);
    };
    const out = (chunk: Buffer | string) => collect(stdout, chunk), err = (chunk: Buffer | string) => collect(stderr, chunk);
    const timer = setTimeout(stop, 5000); timer.unref();
    child.stdout.on("data", out); child.stderr.on("data", err);
    child.stdout.once("error", stop); child.stderr.once("error", stop);
    child.once("error", () => finish(fail()));
    child.once("close", (code, signal) => {
      if (code !== 0 || signal || !Number.isSafeInteger(child.pid)) finish(fail()); else finish(undefined, code);
    });
  });
}
