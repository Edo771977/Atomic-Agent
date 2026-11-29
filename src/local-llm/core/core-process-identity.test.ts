import { execFile, execFileSync } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";
import { readCoreProcessIdentity, readCoreProcessIdentityAsync, withCoreProcessIdentity } from "./core-process-identity.js";

vi.mock("node:child_process", () => ({ execFile: vi.fn(), execFileSync: vi.fn() }));
it.each(["win32", "darwin"] as const)("reads %s identity asynchronously without a synchronous subprocess", async platform => {
  vi.mocked(execFile).mockImplementation(((_file: string, _args: string[], _opts: object, callback: Function) => {
    setImmediate(() => callback(null, platform === "win32" ? '{"start":1700000000123,"executable":"node"}' : "Sun Nov 29 12:00:00 2026\n"));
    return {};
  }) as never);
  expect((await readCoreProcessIdentityAsync(123, platform)).pidStartTimeMs).toBeGreaterThan(0);
  expect(execFileSync).not.toHaveBeenCalled();
});
afterEach(() => vi.resetAllMocks());
it("reads Windows start time and executable with a hidden bounded read-only probe", () => {
  vi.mocked(execFileSync).mockReturnValue('{"start":1700000000123,"executable":"Llama-Server"}');
  expect(readCoreProcessIdentity(123, "win32")).toEqual({ pidStartTimeMs: 1700000000123, pidExecutable: "llama-server" });
  expect(execFileSync).toHaveBeenCalledWith("powershell.exe", expect.arrayContaining(["-NonInteractive"]),
    expect.objectContaining({ timeout: 2000, maxBuffer: 4096, windowsHide: true }));
});
it("keeps an available executable when Windows cannot read start time", () => {
  vi.mocked(execFileSync).mockReturnValue('{"start":null,"executable":"llama-server"}');
  expect(readCoreProcessIdentity(123, "win32")).toEqual({ pidExecutable: "llama-server" });
});
it("treats a failed or malformed Windows query as unknown", () => {
  vi.mocked(execFileSync).mockImplementationOnce(() => { throw new Error("not allowed"); });
  expect(readCoreProcessIdentity(123, "win32")).toEqual({});
  vi.mocked(execFileSync).mockReturnValue("not json");
  expect(readCoreProcessIdentity(123, "win32")).toEqual({});
});
it("never interpolates invalid pids into an OS probe", () => {
  expect(readCoreProcessIdentity(Number.NaN, "win32")).toEqual({});
  expect(execFileSync).not.toHaveBeenCalled();
});
it("preserves already captured identity instead of recapturing a reused pid after unload", () => {
  expect(withCoreProcessIdentity({ pid: 123, pidStartTimeMs: 1000 })).toEqual({ pid: 123, pidStartTimeMs: 1000 });
  expect(execFileSync).not.toHaveBeenCalled();
});
