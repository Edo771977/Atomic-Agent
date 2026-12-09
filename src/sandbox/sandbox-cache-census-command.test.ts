import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { spawn } from "node:child_process";
import { runCacheCensusCommand } from "./sandbox-cache-census-command.js";
vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
let child: EventEmitter & { pid: number; stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> };
beforeEach(() => {
  vi.useFakeTimers(); child = Object.assign(new EventEmitter(), { pid: 123, stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() });
  vi.mocked(spawn).mockReturnValue(child as never);
});
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });
it("keeps the event loop free while a census command is pending, then captures ordinary output", async () => {
  let settled = false; const pending = runCacheCensusCommand("/bin/ps", ["inert"]).then(r => { settled = true; return r; });
  await Promise.resolve(); expect(settled).toBe(false);
  child.stdout.write("ordinary "); child.stdout.write("project with spaces"); child.emit("close", 0, null);
  expect(await pending).toMatchObject({ pid: 123, status: 0, stdout: "ordinary project with spaces", stderr: "" });
  expect(spawn).toHaveBeenCalledWith("/bin/ps", ["inert"], expect.objectContaining({ windowsHide: true, env: { PATH: "/usr/bin:/bin:/usr/sbin", LC_ALL: "C" } }));
  child.stdout.emit("error", Error("late inert pipe error"));
  expect(vi.getTimerCount()).toBe(0); await vi.runAllTimersAsync(); expect(child.kill).not.toHaveBeenCalled();
});
it("times out at the fixed 5 second ceiling and kills only the census child", async () => {
  const pending = runCacheCensusCommand("/bin/ps", []), check = expect(pending).rejects.toThrow(/unavailable/);
  await vi.advanceTimersByTimeAsync(5000); await check; expect(child.kill).toHaveBeenCalledWith("SIGKILL");
});
it("rejects output beyond the fixed byte ceiling without retaining unbounded data", async () => {
  const pending = runCacheCensusCommand("/usr/sbin/lsof", []), check = expect(pending).rejects.toThrow(/unavailable/);
  child.stdout.write(Buffer.alloc(16 * 1024 * 1024 + 1)); await check; expect(child.kill).toHaveBeenCalledWith("SIGKILL");
});
it.each(["error", "nonzero", "signal", "stdout-error", "stderr-error"])("retains uncertainty after %s", async mode => {
  const pending = runCacheCensusCommand("/bin/ps", []), check = expect(pending).rejects.toThrow(/unavailable/);
  if (mode === "error") child.emit("error", Error("inert fixture")); else if (mode === "stdout-error" || mode === "stderr-error") child[mode === "stdout-error" ? "stdout" : "stderr"].emit("error", Error("inert pipe fixture")); else child.emit("close", mode === "nonzero" ? 1 : null, mode === "signal" ? "SIGTERM" : null);
  await check; expect(vi.getTimerCount()).toBe(0);
});
