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

function simulate() {
  Object.defineProperty(process, "platform", { ...original, value: "win32" });
  vi.useFakeTimers();
  const child = Object.assign(new EventEmitter(), {
    pid: 123, kill: vi.fn(() => true), unref: vi.fn(), stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(),
  });
  mocks.spawn.mockReturnValue(child);
  const outcome = runChecks([
    { type: "command", run: "test", timeoutMs: 300 },
    { type: "exact", expected: "ok", caseSensitive: true },
  ], { answer: "ok", workingDir: "D:\\sub folder" });
  queueMicrotask(() => queueMicrotask(() => child.stderr.write(Buffer.from([0]))));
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
