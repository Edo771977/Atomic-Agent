import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { withFileLock } from "./project-lock.js";

const io = vi.hoisted(() => ({
  openSync: vi.fn(), writeSync: vi.fn(), closeSync: vi.fn(), readFileSync: vi.fn(),
  statSync: vi.fn(), rmSync: vi.fn(), accessSync: vi.fn(), fstatSync: vi.fn(), lstatSync: vi.fn(),
}));
vi.mock("node:fs", async importOriginal => ({ ...await importOriginal<typeof import("node:fs")>(), ...io }));

const failure = (code: string) => Object.assign(new Error("synthetic"), { code });
const path = "D:/parent dir/project/sub folder/record.lock";
const fail = (error: Error) => () => { throw error; };
let clock = 0;
beforeEach(() => {
  vi.stubGlobal("process", { ...process, platform: "win32" });
  clock = 0;
  vi.spyOn(Date, "now").mockImplementation(() => clock);
  vi.spyOn(Atomics, "wait").mockImplementation((_array, _index, _value, ms) => {
    clock += ms!;
    return "timed-out";
  });
  io.openSync.mockReturnValue(42);
  io.writeSync.mockImplementation((_fd, body: string) => {
    io.readFileSync.mockReturnValue(body);
    return body.length;
  });
  io.statSync.mockReturnValue({ mtimeMs: 0 });
  io.fstatSync.mockReturnValue({ dev: 1n, ino: 2n });
  io.lstatSync.mockReturnValue({ dev: 1n, ino: 2n });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks(); });

it.each(["EPERM", "EACCES", "EBUSY"])("retries a transient Windows %s only on exclusive open", code => {
  io.openSync.mockImplementationOnce(fail(failure(code)));
  const write = vi.fn(() => 7);
  expect(withFileLock(path, write, { waitMs: 50 })).toEqual({ ok: true, value: 7 });
  expect(io.openSync.mock.calls).toEqual([[path, "wx"], [path, "wx"]]);
  expect(io.writeSync).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(1);
  expect(io.closeSync).toHaveBeenCalledExactlyOnceWith(42);
  expect(io.rmSync).toHaveBeenCalledTimes(1);
});

it("preserves the original error and bounds the last sleep", () => {
  const err = failure("EACCES");
  io.openSync.mockImplementationOnce(fail(err)).mockImplementation(fail(failure("EPERM")));
  let original;
  try { withFileLock(path, vi.fn(), { waitMs: 31 }); } catch (error) { original = error; }
  expect(original).toBe(err);
  expect(clock).toBe(31);
  expect(io.openSync).toHaveBeenCalledTimes(2);
  expect(io.writeSync).not.toHaveBeenCalled();
});

it("does not wait on a known unwritable directory or a non-Windows host", () => {
  const err = failure("EPERM");
  io.openSync.mockImplementation(fail(err));
  io.accessSync.mockImplementationOnce(fail(failure("EACCES")));
  expect(() => withFileLock(path, vi.fn())).toThrow(err);
  vi.stubGlobal("process", { ...process, platform: "linux" });
  expect(() => withFileLock(path, vi.fn())).toThrow(err);
  expect(io.openSync).toHaveBeenCalledTimes(2);
  expect(clock).toBe(0);
});

it("closes and removes a partially written lock without retrying its write", () => {
  const err = failure("EBUSY");
  io.writeSync.mockImplementation(fail(err));
  const write = vi.fn();
  expect(() => withFileLock(path, write)).toThrow(err);
  expect(io.openSync).toHaveBeenCalledTimes(1);
  expect(io.closeSync).toHaveBeenCalledExactlyOnceWith(42);
  expect(io.rmSync).toHaveBeenCalledExactlyOnceWith(path, { force: true });
  expect(write).not.toHaveBeenCalled();
});

it("does not repeat a failing project write", () => {
  const err = failure("EACCES");
  const write = vi.fn(fail(err));
  expect(() => withFileLock(path, write)).toThrow(err);
  expect(write).toHaveBeenCalledTimes(1);
  expect(io.openSync).toHaveBeenCalledTimes(1);
  expect(io.rmSync).toHaveBeenCalledTimes(1);
});

it("keeps a replacement and never retries a short write", () => {
  io.writeSync.mockReturnValueOnce(1);
  io.lstatSync.mockReturnValueOnce({ dev: 1n, ino: 3n });
  expect(() => withFileLock(path, vi.fn())).toThrow(/Incomplete/);
  expect(io.writeSync).toHaveBeenCalledTimes(1);
  expect(io.closeSync).toHaveBeenCalledExactlyOnceWith(42);
  expect(io.rmSync).not.toHaveBeenCalled();
});
