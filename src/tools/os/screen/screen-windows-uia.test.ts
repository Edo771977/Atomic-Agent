import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";
const calls = vi.hoisted(() => ({ spawn: vi.fn(), execFile: vi.fn() }));
vi.mock("node:child_process", () => calls);
import { captureWindowsUia, WINDOWS_UIA_SCRIPT, windowsUiaEnvironment } from "./screen-windows-uia.js";
let child: ChildProcess;
const target = { sessionId: "fixture", appId: "literal ' $(inert); città", generation: "one", pid: 12345, window: 123456 };
beforeEach(() => {
  vi.useFakeTimers(); calls.spawn.mockReset(); calls.execFile.mockReset();
  child = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() }) as unknown as ChildProcess;
  calls.spawn.mockImplementationOnce(() => child).mockImplementation(() => { child = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() }) as unknown as ChildProcess; return child; });
  calls.execFile.mockImplementation(() => { queueMicrotask(() => { child.emit("close", 1); }); });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
it("uses a fixed encoded script and literal stdin data, without shell interpolation or agent credentials", async () => {
  vi.stubEnv("OPENAI_API_KEY", "InertHelperEnvironmentSecret93m");
  let input = ""; child.stdin!.on("data", chunk => { input += String(chunk); });
  const pending = captureWindowsUia(target, new AbortController().signal);
  const [exe, args, options] = calls.spawn.mock.calls[0]!;
  expect(exe).toMatch(/WindowsPowerShell.*powershell\.exe$/i); expect(options).toMatchObject({ shell: false, windowsHide: true });
  expect(Buffer.from(args.at(-1), "base64").toString("utf16le")).toBe(WINDOWS_UIA_SCRIPT);
  expect(args.join(" ")).not.toContain(target.appId); expect(JSON.parse(input)).toMatchObject({ ...target, mode: "capture" });
  expect(JSON.stringify(options.env)).not.toContain("InertHelperEnvironmentSecret93m"); expect(windowsUiaEnvironment().OPENAI_API_KEY).toBeUndefined();
  child.stdout!.emit("data", Buffer.from("ordinary payload")); child.emit("close", 0); expect(await pending).toBe("ordinary payload");
});
it("kills the helper tree on cancellation, settles without payload, and accepts a fresh ordinary call", async () => {
  const controller = new AbortController(); const pending = captureWindowsUia(target, controller.signal); const checked = expect(pending).rejects.toThrow(/cancelled|refused/);
  controller.abort(); await vi.runAllTicks(); await checked;
  expect(calls.execFile.mock.calls[0]![1]).toEqual(["/PID", "12345", "/T", "/F"]);
  expect(calls.execFile.mock.calls[0]![2]).toMatchObject({ windowsHide: true, timeout: 2000 });
  const next = captureWindowsUia(target, new AbortController().signal); child.stdout!.emit("data", Buffer.from("ordinary")); child.emit("close", 0); expect(await next).toBe("ordinary");
});
it("kills the helper tree at five seconds and accepts ordinary output below that budget", async () => {
  const pending = captureWindowsUia(target, new AbortController().signal); const checked = expect(pending).rejects.toThrow(/refused/);
  await vi.advanceTimersByTimeAsync(5000); child.emit("close", 0); await checked; expect(calls.execFile).toHaveBeenCalledTimes(1);
  const next = captureWindowsUia(target, new AbortController().signal); await vi.advanceTimersByTimeAsync(4999); child.stdout!.emit("data", Buffer.from("ordinary")); child.emit("close", 0); expect(await next).toBe("ordinary");
});
it("kills oversized transport before returning bytes and accepts a bounded envelope", async () => {
  const pending = captureWindowsUia(target, new AbortController().signal); const checked = expect(pending).rejects.toThrow(/refused/);
  child.stdout!.emit("data", Buffer.alloc(65537)); child.emit("close", 0); await vi.runAllTicks(); await checked; expect(calls.execFile).toHaveBeenCalledTimes(1);
  const next = captureWindowsUia(target, new AbortController().signal); child.stdout!.emit("data", Buffer.from("ordinary")); child.emit("close", 0); expect(await next).toBe("ordinary");
});
it("never forwards helper stderr or native failure details", async () => {
  const pending = captureWindowsUia(target, new AbortController().signal); child.stderr!.emit("data", Buffer.from("InertErrorSentinel93m")); child.emit("close", 1);
  await expect(pending).rejects.toThrow(/refused/); await expect(pending).rejects.not.toThrow(/InertErrorSentinel93m/);
});
it("starts no helper for an already cancelled call", async () => {
  await expect(captureWindowsUia(target, AbortSignal.abort())).rejects.toThrow(); expect(calls.spawn).not.toHaveBeenCalled();
});

it("still terminates the fixed child if taskkill itself fails", async () => {
  const kill = vi.fn(() => { child.emit("close", 1); return true; }); Object.assign(child, { kill });
  calls.execFile.mockImplementation((_exe, _args, _options, callback) => { queueMicrotask(() => callback(Error("inert taskkill error"))); });
  const controller = new AbortController(); const pending = captureWindowsUia(target, controller.signal); const checked = expect(pending).rejects.toThrow(/refused/);
  controller.abort(); await vi.runAllTicks(); await checked; expect(kill).toHaveBeenCalledWith("SIGKILL");
});
