import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { runChecks } from "./checks.js";

const mocks = vi.hoisted(() => ({ spawn: vi.fn(), rm: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("node:fs/promises", () => ({
  mkdtemp: async () => "SENTINEL", writeFile: async () => {}, rm: mocks.rm,
}));


const original = Object.getOwnPropertyDescriptor(process, "platform")!;
afterEach(() => {
  Object.defineProperty(process, "platform", original);
  vi.useRealTimers();
  vi.resetAllMocks();
});

function simulate(ready = true, workingDir = "D:\\sub folder") {
  Object.defineProperty(process, "platform", { ...original, value: "win32" });
  vi.useFakeTimers();
  const child = Object.assign(new EventEmitter(), {
    pid: 123, kill: vi.fn(() => true), unref: vi.fn(), stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(),
  });
  mocks.spawn.mockReturnValue(child);
  const outcome = runChecks([
    { type: "command", run: "test", timeoutMs: 300 },
    { type: "exact", expected: "ok", caseSensitive: true },
  ], { answer: "ok", workingDir });
  if (ready) queueMicrotask(() => queueMicrotask(() => child.stderr.write(Buffer.from([0]))));
  return { child, outcome };
}

it("bounds unconfirmed shutdown and continues after cleanup failure", async () => {
  mocks.rm.mockRejectedValue(Error("SENTINEL"));
  const { outcome } = simulate();
  const check = expect(outcome).resolves.toMatchObject([
    { passed: false, detail: expect.stringMatching(/may still be running.*cleanup/i) }, { passed: true },
  ]);
  await vi.advanceTimersByTimeAsync(2300);
  await check;
  expect(JSON.stringify(await outcome)).not.toContain("SENTINEL");
});

it("waits for both a successful tree stop and close before cleanup", async () => {
  const { child, outcome } = simulate();

  await vi.advanceTimersByTimeAsync(301);
  expect(mocks.rm).not.toHaveBeenCalled();
  child.emit("close", 1);
  expect((await outcome)[0]?.detail).toBe("timed out after 300ms");
  expect(mocks.rm).toHaveBeenCalledOnce();
});

it("does not mistake an already exited supervisor for a stopped tree", async () => {
  const { child, outcome } = simulate();
  await vi.advanceTimersByTimeAsync(1);
  child.emit("exit", 0);
  await vi.advanceTimersByTimeAsync(300);
  child.emit("close", 0);
  expect((await outcome)[0]?.detail).toContain("may still be running");
  expect(child.kill).not.toHaveBeenCalled();
});

it("reports an unconfirmed stop when the job owner cannot be killed", async () => {
  const { child, outcome } = simulate();
  child.kill.mockReturnValue(false);
  await vi.advanceTimersByTimeAsync(301);
  child.emit("close", 0);
  expect((await outcome)[0]?.detail).toContain("may still be running");
});

it("withholds the launch byte on startup expiry, including late readiness", async () => {
  const { child, outcome } = simulate(false);
  await vi.advanceTimersByTimeAsync(14999);
  expect(child.kill).not.toHaveBeenCalled();
  expect(child.stdin.readableLength).toBe(0);
  await vi.advanceTimersByTimeAsync(1);
  child.stderr.write(Buffer.from([0]));
  child.emit("close", 1);
  expect(child.stdin.readableLength).toBe(0);
  expect((await outcome)[0]).toEqual({ type: "command", passed: false,
    detail: "Check did not start. Windows supervisor startup exceeded 15000ms." });
});

it("refuses a delayed ready event even when the timer has not run", async () => {
  const { child, outcome } = simulate(false);
  await vi.advanceTimersByTimeAsync(1);
  vi.setSystemTime(Date.now() + 15000);
  child.stderr.write(Buffer.from([0]));
  child.emit("close", 0);
  expect(child.stdin.readableLength).toBe(0);
  expect((await outcome)[0]?.detail).toMatch(/did not start.*15000ms/);
});

it.each(["error", "close", "throw"])("fails closed without leaking startup diagnostics on %s", async mode => {
  if (mode === "throw") mocks.spawn.mockImplementationOnce(() => { throw Error("SENTINEL"); });
  const { child, outcome } = simulate(false);
  await vi.advanceTimersByTimeAsync(1);
  if (mode === "error") child.emit("error", Error("SENTINEL"));
  if (mode === "close") {
    child.stderr.write("SENTINEL");
    child.emit("close", 0);
  }
  expect((await outcome)[0]).toMatchObject({ passed: false, detail: expect.stringMatching(/did not start.*required.*unavailable/i) });
  expect(JSON.stringify(await outcome)).not.toContain("SENTINEL");
  expect(mocks.spawn).toHaveBeenCalledOnce();
});

it.each(["D:\\sub folder", "F:\\PROJEC~1\\sub", "E:\\alias link\\sub"])("acknowledges readiness once in %s and keeps combined and split UTF-8", async cwd => {
  const { child, outcome } = simulate(false, cwd);
  await vi.advanceTimersByTimeAsync(1);
  const bytes = Buffer.from("\0perché 🙂!");
  child.stderr.write(bytes.subarray(0, -3));
  child.stderr.write(bytes.subarray(-3));
  child.stdout.write(Buffer.from(" è").subarray(0, 2));
  child.stdout.write(Buffer.from(" è").subarray(2));
  child.emit("close", 3);
  expect((await outcome)[0]?.detail).toBe("exit 3: perché 🙂! è");
  expect(child.stdin.read()).toEqual(Buffer.from("\x01ok"));
  expect(mocks.spawn.mock.calls[0]?.[2].cwd).toBe(cwd);
});

it("never authorizes a late start even if supervisor termination fails", async () => {
  const { child, outcome } = simulate(false);
  child.kill.mockReturnValue(false);
  await vi.advanceTimersByTimeAsync(17000);
  child.stderr.write(Buffer.from([0]));
  expect(child.stdin.destroyed).toBe(true);
  expect(child.stdin.readableLength).toBe(0);
  expect((await outcome)[0]?.detail).toMatch(/did not start.*15000ms/);
});

it("redacts a Windows supervisor error after release", async () => {
  const { child, outcome } = simulate();
  await vi.advanceTimersByTimeAsync(1);
  child.emit("error", Error("SENTINEL"));
  expect((await outcome)[0]).toMatchObject({ passed: false, detail: "could not run: Windows supervisor failed" });
});
