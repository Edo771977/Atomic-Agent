import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runMediaProcess } from "./media-text-process.js";
const host = vi.hoisted(() => ({ spawn: vi.fn(), execFile: vi.fn() }));
vi.mock("node:child_process", () => host);
let child: EventEmitter & { pid: number; stdout: EventEmitter; stderr: EventEmitter; kill: ReturnType<typeof vi.fn> };
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks(); child = Object.assign(new EventEmitter(), { pid: 98765, stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() });
  host.spawn.mockReturnValue(child); host.execFile.mockImplementation((_file, _args, _options, cb) => { queueMicrotask(() => { cb(null); child.emit("close", 1); }); });
  vi.spyOn(process, "kill").mockImplementation(() => { queueMicrotask(() => child.emit("close", 1)); return true; });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
describe("native process owner (simulated child processes)", () => {
  it("normal process uses argv without shell and returns after close", async () => {
    const pending = runMediaProcess("whisper", ["a b.wav"], { signal: new AbortController().signal, timeoutMs: 120000 });
    child.stdout.emit("data", Buffer.from("ordinary")); child.emit("close", 0); expect(await pending).toMatchObject({ code: 0, stdout: "ordinary" });
    expect(host.spawn.mock.calls[0]![2]).toMatchObject({ shell: false, windowsHide: true });
  });
  it("abort closes the owned process tree and discards output", async () => {
    const controller = new AbortController(); const pending = runMediaProcess("whisper", [], { signal: controller.signal, timeoutMs: 120000 });
    child.stdout.emit("data", Buffer.from("SECRET_SENTINEL")); controller.abort(); expect(await pending).toMatchObject({ code: null, stdout: "", stderr: "" });
    if (process.platform === "win32") expect(host.execFile.mock.calls[0]![1]).toEqual(["/PID", "98765", "/T", "/F"]);
    else expect(process.kill).toHaveBeenCalledWith(-98765, "SIGKILL");
  });
  it("deadline closes tree and returns no late transcript", async () => {
    const pending = runMediaProcess("ffmpeg", [], { signal: new AbortController().signal, timeoutMs: 120000 });
    await vi.advanceTimersByTimeAsync(120001); expect(await pending).toMatchObject({ code: null, stdout: "" });
  });
  it("pre-cancel starts no child", async () => {
    const c = new AbortController(); c.abort(); expect((await runMediaProcess("whisper", [], { signal: c.signal, timeoutMs: 120000 })).code).toBeNull(); expect(host.spawn).not.toHaveBeenCalled();
  });
  it("capture overflow kills tree without publishing a partial secret", async () => {
    const pending = runMediaProcess("whisper", [], { signal: new AbortController().signal, timeoutMs: 120000 });
    child.stdout.emit("data", Buffer.alloc(1024 * 1024 + 1)); expect((await pending).stdout).toBe("");
  });
});

it("OCR spawn forwards only the minimal environment, no shell and stops on cancellation", async () => {
  const controller = new AbortController();
  const env = { OMP_THREAD_LIMIT: "1" };
  const pending = runMediaProcess("tesseract", ["input.png", "stdout", "-l", "eng"], { signal: controller.signal, timeoutMs: 30000, env });
  controller.abort();
  expect(await pending).toMatchObject({ code: null, stdout: "" });
  expect(host.spawn.mock.calls[0]![2]).toMatchObject({ shell: false, windowsHide: true, env });
  expect(host.spawn.mock.calls[0]![2].env).toEqual(env);
  if (process.platform === "win32") expect(host.execFile).toHaveBeenCalledOnce();
  else expect(process.kill).toHaveBeenCalledWith(-98765, "SIGKILL");
});

it.each([["Failed loading language 'ita'", null], ["Estimating resolution as 300", 0]] as const)(
  "OCR refuses a silent language fallback but accepts ordinary diagnostics (%s)", async (diagnostic, code) => {
    const pending = runMediaProcess("tesseract", ["input.png", "stdout", "-l", "ita+eng"], {
      signal: new AbortController().signal, timeoutMs: 30000, env: { LANG: "C" }, requireLanguages: true,
    });
    child.stderr.emit("data", Buffer.from(diagnostic)); child.stdout.emit("data", Buffer.from("ordinary"));
    child.emit("close", 0);
    expect(await pending).toMatchObject({ code, stdout: code === 0 ? "ordinary" : "", stderr: "" });
  });
