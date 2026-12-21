import { execFile, execFileSync } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";
import { readCoreProcessIdentity, readCoreProcessIdentityAsync, readCoreProcessIdentitySync, withCoreProcessIdentity } from "./core-process-identity.js";

const probe = vi.hoisted(() => ({ stdinEnd: vi.fn(), raw: "", error: null as Error | null, hold: false, finish: undefined as ((error: Error | null, stdout: string, stderr: string) => void) | undefined }));
// Exercise the existing Node 25 probes even on an FFI-capable host.
vi.mock("../../native/windows-process.js", () => ({
  windowsCore: () => undefined, windowsProcess: () => undefined, windowsListeners: () => undefined,
}));
vi.mock("node:child_process", () => ({
  execFileSync: vi.fn(),
  execFile: vi.fn((_file: unknown, _args: unknown, _options: unknown, callback: NonNullable<typeof probe.finish>) => {
    if (probe.hold) probe.finish = callback;
    else callback(probe.error, probe.raw, "");
    return { stdin: { end: probe.stdinEnd } };
  }),
}));
afterEach(() => {
  vi.clearAllMocks();
  probe.raw = ""; probe.error = null; probe.hold = false; probe.finish = undefined;
});
it("reads Windows start time and executable with a hidden bounded asynchronous probe", async () => {
  probe.raw = '{"start":1700000000123,"executable":"Llama-Server"}';
  await expect(readCoreProcessIdentity(123, "win32")).resolves.toEqual({ pidStartTimeMs: 1700000000123, pidExecutable: "llama-server" });
  expect(execFile).toHaveBeenCalledWith("powershell.exe", expect.arrayContaining(["-NonInteractive"]),
    expect.objectContaining({ timeout: 2000, maxBuffer: 4096, windowsHide: true }), expect.any(Function));
  expect(execFileSync).not.toHaveBeenCalled();
});
it("allows the event loop to progress while Windows identity is pending", async () => {
  probe.hold = true;
  const pending = readCoreProcessIdentity(123, "win32");
  expect(pending).toBeInstanceOf(Promise);
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(probe.finish).toBeTypeOf("function");
  probe.finish!(null, '{"start":1000,"executable":"llama-server"}', "");
  await expect(pending).resolves.toEqual({ pidStartTimeMs: 1000, pidExecutable: "llama-server" });
  expect(execFileSync).not.toHaveBeenCalled();
});
it("keeps an available executable when Windows cannot read start time", async () => {
  probe.raw = '{"start":null,"executable":"llama-server"}';
  await expect(readCoreProcessIdentity(123, "win32")).resolves.toEqual({ pidExecutable: "llama-server" });
});
it("treats a failed or malformed Windows query as unknown", async () => {
  probe.error = new Error("not allowed");
  await expect(readCoreProcessIdentity(123, "win32")).resolves.toEqual({});
  probe.error = null; probe.raw = "not json";
  await expect(readCoreProcessIdentity(123, "win32")).resolves.toEqual({});
});
it("never interpolates invalid pids into an OS probe", async () => {
  await expect(readCoreProcessIdentity(Number.NaN, "win32")).resolves.toEqual({});
  expect(execFile).not.toHaveBeenCalled();
  expect(execFileSync).not.toHaveBeenCalled();
});
it("preserves already captured identity instead of recapturing a reused pid after unload", async () => {
  await expect(withCoreProcessIdentity({ pid: 123, pidStartTimeMs: 1000 })).resolves.toEqual({ pid: 123, pidStartTimeMs: 1000 });
  expect(execFile).not.toHaveBeenCalled();
  expect(execFileSync).not.toHaveBeenCalled();
});

it("closes PowerShell stdin instead of leaving the identity probe waiting for input", async () => {
  probe.raw = '{"start":1000,"executable":"node"}';
  await expect(readCoreProcessIdentity(123, "win32")).resolves.toEqual({ pidStartTimeMs: 1000, pidExecutable: "node" });
  expect(probe.stdinEnd).toHaveBeenCalledOnce();
});

it.each(["win32", "darwin"] as const)("reads %s launch identity asynchronously without a synchronous subprocess", async platform => {
  probe.raw = platform === "win32" ? '{"start":1700000000123,"executable":"node"}' : "Sun Nov 29 12:00:00 2026\n";
  expect((await readCoreProcessIdentityAsync(123, platform)).pidStartTimeMs).toBeGreaterThan(0);
  expect(probe.stdinEnd).toHaveBeenCalledOnce();
  expect(execFileSync).not.toHaveBeenCalled();
});

it("preserves main's synchronous registration identity contract", () => {
  vi.mocked(execFileSync).mockReturnValue('{"start":1700000000123,"executable":"node"}');
  expect(readCoreProcessIdentitySync(123, "win32")).toEqual({ pidStartTimeMs: 1700000000123, pidExecutable: "node" });
});
