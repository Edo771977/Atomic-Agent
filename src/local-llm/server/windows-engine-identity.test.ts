import { beforeEach, expect, it, vi } from "vitest";
const probe = vi.hoisted(() => ({ exec: vi.fn(), end: vi.fn(), row: {} as Record<string, unknown>, error: null as Error | null }));
// Exercise the existing Node 25 probes even on an FFI-capable host.
vi.mock("../../native/windows-process.js", () => ({
  windowsCore: () => undefined, windowsProcess: () => undefined, windowsListeners: () => undefined,
}));
vi.mock("node:child_process", async original => ({ ...await original<typeof import("node:child_process")>(), execFile: probe.exec }));
import { readEngineIdentity } from "./engine-pid-identity.js";
beforeEach(() => {
  probe.exec.mockReset(); probe.end.mockReset(); probe.error = null;
  probe.row = { pid: 4242, start: 1700000000000, executable: "C:\\state\\backend\\llama-server.exe" };
  probe.exec.mockImplementation((_file, _args, _opts, callback) => {
    queueMicrotask(() => callback(probe.error, JSON.stringify(probe.row)));
    return { stdin: { end: probe.end } };
  });
});
it("reads PID, start and full image in one stdin-closed CIM snapshot with the requested stop timeout", async () => {
  expect(await readEngineIdentity(4242, "win32", 10_000)).toEqual({ pidStartTimeMs: 1700000000000, pidExecutable: probe.row.executable });
  expect(probe.exec).toHaveBeenCalledTimes(1);
  expect(probe.exec.mock.calls[0]![2]).toMatchObject({ timeout: 10_000, windowsHide: true });
  expect(probe.end).toHaveBeenCalledTimes(1);
});
it("refuses a CIM row for a different PID", async () => {
  probe.row.pid = 5151;
  expect(await readEngineIdentity(4242, "win32", 10_000)).toEqual({});
});
it("returns unknown when PowerShell is absent or its bounded read fails", async () => {
  probe.error = Object.assign(new Error("unavailable"), { code: "ENOENT" });
  expect(await readEngineIdentity(4242, "win32", 10_000)).toEqual({});
});
it.each([0, -1, -10_000])("does not launch PowerShell for an exhausted identity timeout: %s", async timeoutMs => {
  expect(await readEngineIdentity(4242, "win32", timeoutMs)).toEqual({});
  expect(probe.exec).not.toHaveBeenCalled();
  expect(probe.end).not.toHaveBeenCalled();
});
