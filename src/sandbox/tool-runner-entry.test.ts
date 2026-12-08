import { afterEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { join } from "node:path";

const lifecycle = vi.hoisted(() => ({
  table: vi.fn(), children: vi.fn(), unlink: vi.fn(), publish: vi.fn(), spawn: vi.fn(), cache: vi.fn(),
}));
vi.mock("node:child_process", () => ({ spawn: lifecycle.spawn }));
vi.mock("node:fs", () => ({ unlinkSync: lifecycle.unlink, writeFileSync: vi.fn() }));
vi.mock("./tool-process-identity.js", () => ({ readProcessTable: lifecycle.table }));
vi.mock("./tool-runner-registry.js", () => ({ writeToolRunnerRecord: lifecycle.publish }));
vi.mock("./tool-runner-lifetime.js", () => ({ linuxRunnerHasChildren: lifecycle.children }));
vi.mock("./sandbox-private-cache.js", () => ({ cleanupPrivateCache: lifecycle.cache }));
import { runToolRunner } from "./tool-runner-entry.js";

const originalExitCode = process.exitCode;
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); process.exitCode = originalExitCode; });

it.skipIf(process.platform !== "linux")("retains both records across a missed adoption snapshot and cleans up only after verified completion", async () => {
  vi.useFakeTimers();
  lifecycle.table.mockReturnValueOnce(new Map([[process.pid, { pid: process.pid, ppid: 1, startTime: "boot:1" }]]))
    .mockReturnValue(new Map());
  lifecycle.children.mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false);
  lifecycle.publish.mockImplementation((dir: string) => `${dir}/record.json`);
  const child = Object.assign(new EventEmitter(), { pid: 99 });
  lifecycle.spawn.mockReturnValue(child);
  let completed = false;
  const lease = { path: "/tmp/atomic-agent-tool-cache-fixture", dev: "1", ino: "2" };
  const done = runToolRunner({ command: "synthetic", args: [], cwd: "/fixture", env: {}, stateDir: "/state", discoveryDir: "/discovery", executionId: "a".repeat(32), privateCache: lease })
    .then(() => { completed = true; });
  child.emit("exit", 0, null);
  await vi.advanceTimersByTimeAsync(0);
  expect(lifecycle.publish).toHaveBeenCalledTimes(2);
  expect(lifecycle.unlink).not.toHaveBeenCalled();
  expect(lifecycle.cache).not.toHaveBeenCalled();
  expect(completed).toBe(false);
  await vi.advanceTimersByTimeAsync(50);
  expect(lifecycle.unlink).not.toHaveBeenCalled();
  expect(lifecycle.cache).not.toHaveBeenCalled();
  expect(completed).toBe(false);
  await vi.advanceTimersByTimeAsync(50);
  await done;
  expect(completed).toBe(true);
  expect(lifecycle.cache).toHaveBeenCalledExactlyOnceWith(lease);
  expect(lifecycle.unlink.mock.calls).toEqual([["/state/tool-runners/record.json"], ["/discovery/record.json"]]);
  expect(process.exitCode).toBe(0);
});

it.skipIf(process.platform !== "linux")("retains attestation after a transient process-table failure until a verifiable view permits cleanup", async () => {
  vi.useFakeTimers();
  lifecycle.table.mockReturnValueOnce(new Map([[process.pid, { pid: process.pid, ppid: 1, startTime: "boot:1" }]]))
    .mockImplementationOnce(() => { throw new Error("transient snapshot unavailable"); })
    .mockReturnValue(new Map());
  lifecycle.children.mockReturnValue(false);
  lifecycle.publish.mockImplementation((dir: string) => `${dir}/record.json`);
  const child = Object.assign(new EventEmitter(), { pid: 99 });
  lifecycle.spawn.mockReturnValue(child);
  let completed = false;
  let failure: unknown;
  const done = runToolRunner({ command: "synthetic", args: [], cwd: "/fixture", env: {}, stateDir: "/state", discoveryDir: "/discovery", executionId: "a".repeat(32) })
    .then(() => { completed = true; }, error => { failure = error; });
  child.emit("exit", 7, null);
  await vi.advanceTimersByTimeAsync(0);
  expect(lifecycle.unlink).not.toHaveBeenCalled();
  expect(completed).toBe(false);
  expect(failure).toBeUndefined();
  await vi.advanceTimersByTimeAsync(50);
  await done;
  expect(failure).toBeUndefined();
  expect(completed).toBe(true);
  expect(lifecycle.unlink.mock.calls).toEqual([["/state/tool-runners/record.json"], ["/discovery/record.json"]]);
  expect(process.exitCode).toBe(7);
});

it("preserves macOS rejection when the post-exit process census is unavailable", async () => {
  vi.useFakeTimers();
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  try {
    Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
    lifecycle.table.mockReturnValueOnce(new Map([[process.pid, { pid: process.pid, ppid: 1, startTime: "fixture" }]]))
      .mockImplementation(() => { throw new Error("ps snapshot unavailable"); });
    lifecycle.publish.mockImplementation((dir: string) => join(dir, "record.json"));
    const child = Object.assign(new EventEmitter(), { pid: 99 });
    lifecycle.spawn.mockReturnValue(child);
    let failure: unknown;
    const done = runToolRunner({ command: "synthetic", args: [], cwd: "/fixture", env: {}, stateDir: "/state", discoveryDir: "/discovery", executionId: "a".repeat(32), privateCache: { path: "/tmp/atomic-agent-tool-cache-fixture", dev: "1", ino: "2" } })
      .catch(error => { failure = error; });
    child.emit("exit", 0, null);
    await vi.advanceTimersByTimeAsync(0);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("ps snapshot unavailable");
    expect(lifecycle.children).not.toHaveBeenCalled();
    expect(lifecycle.cache).not.toHaveBeenCalled();
    expect(lifecycle.unlink.mock.calls).toEqual([[join("/state", "tool-runners", "record.json")], [join("/discovery", "record.json")]]);
    await done;
  } finally { Object.defineProperty(process, "platform", platform); }
});
