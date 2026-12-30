import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { interpretHookRun } from "./hook-output.js";
import { runHookCommand } from "./hook-runner.js";

const mock = vi.hoisted(() => ({
  spawn: vi.fn(), table: vi.fn(), pin: vi.fn(), list: vi.fn(), read: vi.fn(),
}));
vi.mock("node:fs", async importOriginal => ({
  ...await importOriginal<typeof import("node:fs")>(), readdirSync: mock.list, readFileSync: mock.read,
}));
vi.mock("node:child_process", () => ({ spawn: mock.spawn }));
vi.mock("../native/windows-process.js", () => ({
  windowsProcessTable: mock.table, holdWindowsProcess: mock.pin,
}));

const hook = { type: "command", command: "SENTINEL", source: { kind: "user", file: "SENTINEL" }, timeoutMs: 100 } as const;
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const root = { pid: 123, ppid: process.pid, startTime: "100" };
const leaf = { pid: 124, ppid: 123, startTime: "200" };
const rows = (...entries: typeof root[]) => new Map(entries.map(row => [row.pid, row]));

function simulate(platform = "win32", cwd = "D:\\my project\\sub") {
  vi.useFakeTimers();
  mock.list.mockReturnValue([]);
  const kill = vi.fn((_pid: number, _signal: NodeJS.Signals | 0) => true);
  vi.stubGlobal("process", Object.create(process, { platform: { value: platform }, kill: { value: kill } }));
  const child = Object.assign(new EventEmitter(), {
    pid: 123, kill: vi.fn(), unref: vi.fn(), stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
  });
  const task = new EventEmitter();
  mock.spawn.mockReturnValueOnce(child).mockReturnValue(task);
  const terminate = vi.fn((_pid: number) => true);
  mock.pin.mockImplementation((pid: number) => ({ terminate: () => terminate(pid), startTime: pid === 123 ? "100" : "200", close: vi.fn() }));
  mock.table.mockReturnValue(rows(root, leaf));
  const ac = new AbortController();
  const result = runHookCommand(hook, {}, { cwd, signal: ac.signal });
  return { child, task, kill, ac, result, terminate };
}

function gone(): never {
  throw Object.assign(new Error("no such group"), { code: "ESRCH" });
}

it.each(["linux", "darwin"])("returns promptly on %s and never signals an empty group again", async platform => {
  const { child, kill, result } = simulate(platform);
  kill.mockReturnValueOnce(true).mockImplementation(gone);
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(2500);
  expect(await result).toMatchObject({ timedOut: true, stopConfirmed: true, durationMs: 100 });
  expect(kill.mock.calls).toEqual([[-123, "SIGTERM"], [-123, 0]]);
});

it("cancels escalation when the last child exits between polls", async () => {
  const { child, kill, result } = simulate("linux");
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  kill.mockImplementationOnce(gone);
  await vi.advanceTimersByTimeAsync(2500);
  expect(await result).toMatchObject({ timedOut: true, stopConfirmed: true, durationMs: 125 });
  expect(kill).not.toHaveBeenCalledWith(-123, "SIGKILL");
  expect(mock.list).not.toHaveBeenCalled();
});

it.each(["linux", "darwin"])("keeps checking a resistant group on %s and escalates at 2 s", async platform => {
  const { child, kill, result } = simulate(platform);
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(1999);
  expect(kill).toHaveBeenCalledWith(-123, 0);
  expect(kill).not.toHaveBeenCalledWith(-123, "SIGKILL");
  await vi.advanceTimersByTimeAsync(1);
  expect(kill).toHaveBeenCalledWith(-123, "SIGKILL");
  // No visible members in /proc is not evidence that the group is empty.
  await vi.advanceTimersByTimeAsync(500);
  expect(await result).toMatchObject({ timedOut: true, stopConfirmed: false, durationMs: 2600 });
});

function zombieGroup(platform = "linux", childState = "R") {
  const run = simulate(platform);
  mock.list.mockReturnValue(["self", "1", "124"]);
  mock.read.mockImplementation((path: string) => {
    if (path === "/proc/1/stat") return "1 (init) S 0 1 1";
    if (path === "/proc/124/stat") return "124 (a ) b (c)) Z 1 123 123";
    if (childState === "EACCES") throw Object.assign(Error(), { code: "EACCES" });
    return `125 (new child) ${childState} 1 123 123`;
  });
  return run;
}

it("confirms two Linux zombie-only scans after close, even with spaces and parentheses in stat", async () => {
  const { child, kill, result } = zombieGroup();
  await vi.advanceTimersByTimeAsync(200);
  expect(mock.list).not.toHaveBeenCalled();
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(25);
  expect(mock.list).toHaveBeenCalledExactlyOnceWith("/proc");
  await vi.advanceTimersByTimeAsync(25);
  expect(mock.list).toHaveBeenCalledTimes(2);
  const signals = kill.mock.calls.length;
  await vi.advanceTimersByTimeAsync(2500);
  expect(await result).toMatchObject({ stopConfirmed: true, durationMs: 250 });
  expect(kill).toHaveBeenCalledTimes(signals);
});

it("escalates at 2 s when a live process shares the group with a zombie", async () => {
  const { child, kill, result } = zombieGroup();
  mock.list.mockReturnValue(["124", "125"]);
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(1999);
  expect(kill).not.toHaveBeenCalledWith(-123, "SIGKILL");
  expect(mock.list.mock.calls.length).toBeLessThan(20);
  await vi.advanceTimersByTimeAsync(1);
  expect(kill).toHaveBeenCalledWith(-123, "SIGKILL");
  await vi.advanceTimersByTimeAsync(500);
  expect(await result).toMatchObject({ stopConfirmed: false, durationMs: 2600 });
});

it("requires two fresh scans if a child appears between scans", async () => {
  const { child, result } = zombieGroup();
  mock.list.mockReturnValueOnce(["124"]).mockReturnValueOnce(["124", "125"]);
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(2500);
  expect(mock.list).toHaveBeenCalledTimes(4);
  expect((await result).stopConfirmed).toBe(true);
});

it("does not infer a stopped group from an unsuccessful probe", async () => {
  const { child, kill, result } = zombieGroup();
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  kill.mockImplementation(() => { throw Object.assign(Error(), { code: "EPERM" }); });
  await vi.advanceTimersByTimeAsync(2500);
  expect(mock.list).not.toHaveBeenCalled();
  expect((await result).stopConfirmed).toBe(false);
});

it.each(["missing", "unreadable"])("keeps the normal deadline with %s proc data", async mode => {
  const { child, kill, result } = zombieGroup("linux", "EACCES");
  if (mode === "missing") mock.list.mockImplementation(() => { throw Object.assign(Error(), { code: "ENOENT" }); });
  else mock.list.mockReturnValue(["124", "125"]);
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(2500);
  expect(mock.list).toHaveBeenCalled();
  expect(kill).toHaveBeenCalledWith(-123, "SIGKILL");
  expect(await result).toMatchObject({ stopConfirmed: false, durationMs: 2600 });
});

it("never scans /proc on macOS", async () => {
  const { child, result } = zombieGroup("darwin");
  await vi.advanceTimersByTimeAsync(100);
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(2500);
  expect(mock.list).not.toHaveBeenCalled();
  expect((await result).stopConfirmed).toBe(false);
});

it("checks for disappearance just before escalation", async () => {
  const { child, kill, result } = simulate("linux");
  await vi.advanceTimersByTimeAsync(2099);
  child.emit("close", null);
  kill.mockImplementation(gone);
  await vi.advanceTimersByTimeAsync(1);
  expect(kill).not.toHaveBeenCalledWith(-123, "SIGKILL");
  expect((await result).stopConfirmed).toBe(true);
});

it.each(["linux", "darwin"])("escalates on %s after cancellation and early shell close", async platform => {
  const { child, kill, ac, result } = simulate(platform);
  ac.abort();
  child.emit("close", null);
  expect((await result).spawnError).toBe("cancelled");
  expect(kill).toHaveBeenCalledWith(-123, "SIGTERM");
  await vi.advanceTimersByTimeAsync(2000);
  expect(kill).toHaveBeenCalledWith(-123, "SIGKILL");
});

it.each(["missing", "denied", "gone", "hung"])("does not claim a stop with taskkill %s", async mode => {
  const { child, task, result } = simulate();
  mock.table.mockReturnValue(undefined);
  await vi.advanceTimersByTimeAsync(100);
  expect(mock.spawn.mock.calls[1]?.[1]).toEqual(["/PID", "123", "/T", "/F"]);
  if (mode === "missing") task.emit("error", Error("SENTINEL"));
  else if (mode !== "hung") task.emit("close", mode === "gone" ? 128 : 1);
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(2500);
  const verdict = interpretHookRun("PreToolUse", hook, await result);
  expect(verdict.decision).toBe("none");
  expect(verdict.error).toMatch(/could not confirm/i);
  expect(verdict.error).toContain('hook "SENTINEL" from user hooks (SENTINEL)');
  expect(verdict.error).not.toContain("was stopped");
});

it.each(["E:\\alias link\\sub", "F:\\PROJEC~1\\sub", "D:\\work space\\sub"])("accepts normal completion in %s without a census", async cwd => {
  const { child, result } = simulate("win32", cwd);
  child.emit("close", 0);
  expect((await result).exitCode).toBe(0);
  expect(mock.spawn).toHaveBeenCalledOnce();
  expect(mock.spawn.mock.calls[0]?.[1].cwd).toBe(cwd);
  expect(mock.table).not.toHaveBeenCalled();
});

it("targets only a verified surviving child when the shell exited", async () => {
  const { child, terminate, result } = simulate();
  child.emit("exit", 0);
  mock.table.mockReturnValue(rows(leaf, { ...leaf, pid: 125, startTime: "90" }));
  await vi.advanceTimersByTimeAsync(100);
  expect(terminate.mock.calls).toEqual([[124]]);
  mock.table.mockReturnValue(rows());
  child.emit("close", null);
  await vi.advanceTimersByTimeAsync(2500);
  expect(mock.spawn).toHaveBeenCalledOnce();
  expect((await result).timedOut).toBe(true);
});

it("does not target a recycled root or its new children", async () => {
  const { child, result, terminate } = simulate();
  child.emit("exit", 0);
  mock.table.mockReturnValue(rows({ ...root, startTime: "150" }, leaf));
  await vi.advanceTimersByTimeAsync(2600);
  expect(mock.spawn).toHaveBeenCalledOnce();
  expect(terminate).not.toHaveBeenCalled();
  expect(interpretHookRun("PreToolUse", hook, await result).error).toMatch(/could not confirm/i);
});
