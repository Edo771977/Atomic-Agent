import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { spawnChrome, stopChrome } from "./spawn-chrome.js";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async importOriginal => ({ ...await importOriginal<object>(), spawn }));
vi.mock("node:fs/promises", async importOriginal => ({ ...await importOriginal<object>(), mkdir: vi.fn() }));

const original = process.getBuiltinModule;
const input = { executablePath: "D:\\Program Files\\Chromium\\chrome.exe", args: ["--user-data-dir=D:\\TESTPR~1\\sub project"],
  userDataDir: "D:\\TESTPR~1\\sub project", cdpPort: 1234, readinessTimeoutMs: 200 };
function windows(ffi?: unknown, arch = "x64") {
  vi.spyOn(process, "platform", "get").mockReturnValue("win32");
  vi.spyOn(process, "arch", "get").mockReturnValue(arch as NodeJS.Architecture);
  vi.spyOn(process, "getBuiltinModule").mockImplementation(((id: string) =>
    id === "node:ffi" ? ffi : original(id)) as typeof original);
  vi.stubGlobal("fetch", async () => ({ ok: true, text: async () => "" }));
  const proc = Object.assign(new EventEmitter(), { pid: 987, exitCode: null, signalCode: null, kill: vi.fn() });
  spawn.mockReset().mockReturnValueOnce(proc).mockImplementation(() => { proc.emit("exit", 1); });
  return proc;
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each(["x64", "ia32"])("uses the main launch and tree stop without supported FFI (%s)", async arch => {
  const proc = windows(arch === "ia32" ? {} : undefined, arch);
  const running = await spawnChrome(input);
  expect(running.proc).toBe(proc);
  await stopChrome(running.proc);
  expect(spawn.mock.calls).toEqual([[input.executablePath, input.args, { detached: false, stdio: ["ignore", "pipe", "pipe"] }],
    ["taskkill", ["/PID", "987", "/T", "/F"], { stdio: "ignore", windowsHide: true }]]);
});
it("cleans up a legacy readiness failure with the same taskkill", async () => {
  windows();
  await expect(spawnChrome({ ...input, readinessTimeoutMs: 0 })).rejects.toThrow("did not become ready");
  expect(spawn.mock.calls[1]?.slice(0, 2)).toEqual(["taskkill", ["/PID", "987", "/T", "/F"]]);
});
it.each([0n, 77n])("does not spawn after a job or process creation failure (%s)", async job => {
  const close = vi.fn();
  const functions = { CreateJobObjectW: () => job, SetInformationJobObject: () => 1,
    InitializeProcThreadAttributeList: () => 1, UpdateProcThreadAttribute: () => 1,
    CreateProcessW: () => 0, DeleteProcThreadAttributeList: vi.fn(), CloseHandle: close };
  windows({ dlopen: () => ({ functions }), getRawPointer: () => 1n });
  await expect(spawnChrome(input)).rejects.toThrow("Cannot start");
  expect(spawn).not.toHaveBeenCalled();
  expect(close.mock.calls).toEqual(job ? [[job]] : []);
});

it("retains a job on failed readiness until both identities settle, closing each handle once", async () => {
  let clear = false;
  const close = vi.fn();
  const functions = {
    CreateJobObjectW: () => 77n, SetInformationJobObject: () => 1,
    InitializeProcThreadAttributeList: () => 1, UpdateProcThreadAttribute: () => 1,
    CreateProcessW: (...args: Buffer[]) => {
      args[9]!.writeBigUInt64LE(88n); args[9]!.writeBigUInt64LE(99n, 8);
      args[9]!.writeUInt32LE(42, 16); return 1;
    },
    DeleteProcThreadAttributeList: vi.fn(), CloseHandle: close, TerminateJobObject: () => 1,
    QueryInformationJobObject: () => Number(clear), GetExitCodeProcess: () => 1, WaitForSingleObject: () => 0,
  };
  windows({ dlopen: () => ({ functions }), getRawPointer: () => 1n });
  const retained = vi.fn();
  await expect(spawnChrome({ ...input, readinessTimeoutMs: 0, onUncertainJob: retained })).rejects.toThrow("uncertain");
  expect(retained).toHaveBeenCalledTimes(1);
  expect(close.mock.calls).toEqual([[99n]]);
  clear = true;
  await stopChrome(retained.mock.calls[0]![0]);
  expect(close.mock.calls).toEqual([[99n], [88n], [77n]]);
  expect(spawn).not.toHaveBeenCalled();
});
