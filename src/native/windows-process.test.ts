import { afterEach, expect, it, vi } from "vitest";
import { readWindowsEngineIdentity } from "../local-llm/server/windows-engine-identity.js";
import { judgeEnginePid, noteSkippedStop } from "../local-llm/server/engine-pid-identity.js";
import { findPortHolder } from "../local-llm/server/port-holder.js";
import { coreProcessIdentityState, readCoreProcessIdentitySync, readCoreProcessIdentityAsync } from "../local-llm/core/core-process-identity.js";
import { readProcessTable } from "../sandbox/tool-process-identity.js";

const exec = vi.hoisted(() => vi.fn());
const append = vi.hoisted(() => vi.fn());
vi.mock("node:fs", async original => ({
  ...await original<typeof import("node:fs")>(), appendFileSync: append,
}));
vi.mock("node:child_process", async original => ({
  ...await original<typeof import("node:child_process")>(), execFile: exec, execFileSync: exec, spawnSync: exec,
}));

const pid = 4242, start = 1700000000123, ticks = 133444736001234567n;
const image = "D:\\work space\\sub\\backend\\llama-server.exe";
function fixture(path = image, owners = [pid]) {
  const calls = {
    OpenProcess: vi.fn(() => 77n),
    CloseHandle: vi.fn(() => 1),
    GetProcessTimes: vi.fn((_h: bigint, created: Buffer, _exit?: Buffer) => { created.writeBigUInt64LE(ticks); return 1; }),
    QueryFullProcessImageNameW: vi.fn((_h: bigint, _flags: number, buf: Buffer, size: Buffer) => {
      size.writeUInt32LE(path.length);
      buf.write(path, "utf16le");
      return 1;
    }),
    NtQuerySystemInformation: (_info: number, buf: Buffer, _length: number, size: Buffer) => {
      size.writeUInt32LE(256);
      buf.writeBigInt64LE(ticks, 32);
      buf.writeBigUInt64LE(BigInt(pid), 80);
      buf.writeBigUInt64LE(123n, 88);
      return 0;
    },
    GetExtendedTcpTable: (buf: Buffer, size: Buffer, _sort: number, family: number) => {
      const row = family === 2 ? 24 : 56;
      const rows = family === 2 ? owners.slice(0, 1) : owners.slice(1);
      size.writeUInt32LE(4 + row * rows.length);
      buf.writeUInt32LE(rows.length);
      rows.forEach((owner, i) => {
        const pos = 4 + row * i;
        buf.writeUInt32LE(2, pos + (family === 2 ? 0 : 48));
        buf.writeUInt16BE(19600, pos + (family === 2 ? 8 : 20));
        buf.writeUInt32LE(owner, pos + row - 4);
      });
      return 0;
    },
  };
  const dlopen = vi.fn((_name: string, _definitions: object) => ({ functions: calls }));
  const ffi = { dlopen, getRawPointer: () => 0x10000n };
  const getBuiltinModule = vi.fn((): unknown => ffi);
  vi.stubGlobal("process", Object.create(process, {
    platform: { value: "win32" }, arch: { value: "x64" }, getBuiltinModule: { value: getBuiltinModule },
  }));
  return { calls, dlopen, getBuiltinModule };
}
afterEach(() => { vi.unstubAllGlobals(); exec.mockReset(); });

it.each([image, "E:\\PROJEC~1\\sub\\llama-server.exe", "F:\\link\\sub\\llama-server.exe"])("keeps the path %s and derives the core name", async path => {
  const { calls, dlopen } = fixture(path);
  expect(await readWindowsEngineIdentity(pid)).toEqual({ pidStartTimeMs: start, pidExecutable: path });
  expect(calls.OpenProcess).toHaveBeenCalledWith(0x1000, 0, pid);
  expect(calls.CloseHandle).toHaveBeenCalledWith(77n);
  expect(dlopen).toHaveBeenCalledWith("kernel32.dll", {
    OpenProcess: { arguments: ["uint32","uint32","uint32"], return: "pointer" },
    GetProcessTimes: { arguments: ["pointer","buffer","buffer","buffer","buffer"], return: "uint32" },
    QueryFullProcessImageNameW: { arguments: ["pointer","uint32","buffer","buffer"], return: "uint32" },
    CloseHandle: { arguments: ["pointer"], return: "uint32" },
  });
  expect(readCoreProcessIdentitySync(pid)).toEqual({ pidStartTimeMs: start, pidExecutable: "llama-server" });
  expect(await readCoreProcessIdentityAsync(pid)).toEqual({ pidStartTimeMs: start });
  expect(await coreProcessIdentityState({ pid, pidStartTimeMs: start, pidExecutable: "llama-server" })).toBe("same");
  expect(await coreProcessIdentityState({ pid, pidStartTimeMs: start, pidExecutable: "other" })).toBe("different");
  expect(exec).not.toHaveBeenCalled();
});
it("refuses reused PID and a non-engine path, accepts the registered instance", async () => {
  const { calls } = fixture();
  const judge = (ms: number) => judgeEnginePid(pid, { selfPid: 1, parentPid: 2, record: { pid, pidStartTimeMs: ms, pidExecutable: image } });
  expect(await judge(start)).toEqual({ signal: true });
  expect(await judge(start + 1)).toMatchObject({ signal: false, why: "different" });
  calls.QueryFullProcessImageNameW.mockImplementation((_h, _f, buf, size) => {
    const other = "D:\\sub\\other.exe";
    size.writeUInt32LE(other.length); buf.write(other, "utf16le"); return 1;
  });
  expect(await judge(start)).toMatchObject({ signal: false, why: "not-engine" });
});
it("keeps parent and DMTF microseconds from one snapshot", () => {
  fixture();
  expect(readProcessTable().get(pid)).toEqual({ pid, ppid: 123, startTime: "133444736001234560" });
});
it.each([0, 4, pid, 123])("only permits zero creation time for idle (row %i)", id => {
  const { calls } = fixture();
  const census = calls.NtQuerySystemInformation;
  calls.NtQuerySystemInformation = (info, buf, length, size) => {
    census(info, buf, length, size);
    if (id === pid) buf.writeBigInt64LE(0n, 32);
    else {
      size.writeUInt32LE(512);
      buf.writeUInt32LE(256);
      buf.writeBigUInt64LE(BigInt(id), 256 + 80);
    }
    return 0;
  };
  if (id === 0) expect(readProcessTable().get(pid)?.ppid).toBe(123);
  else expect(() => readProcessTable()).toThrow("Windows process snapshot unavailable");
});
it.each(["System", "llama-server.exe", "D:\\SENTINEL\\System", "SENTINEL.exe"])(
  "keeps protected image hints out of identity decisions (%s)", async name => {
    const { calls } = fixture();
    calls.OpenProcess.mockReturnValue(0n);
    const census = vi.fn((_info: number, buf: Buffer, _length: number, size: Buffer) => {
      size.writeUInt32LE(384);
      buf.writeBigInt64LE(ticks, 32);
      buf.writeBigUInt64LE(BigInt(pid), 80);
      buf.writeUInt16LE(name.length * 2, 56);
      buf.writeUInt16LE(name.length * 2 + 2, 58);
      buf.writeBigUInt64LE(0x10100n, 64);
      buf.write(name, 256, "utf16le");
      return 0;
    });
    calls.NtQuerySystemInformation = census;
    const verdict = await judgeEnginePid(pid, {
      selfPid: 1, parentPid: 2, record: { pid, pidStartTimeMs: start, pidExecutable: image },
    });
    expect(verdict).toEqual({ signal: false, why: "unknown", image: null });
    expect(census).not.toHaveBeenCalled();
    if (verdict.signal) throw Error("unexpected signal");
    noteSkippedStop("fake.log", pid, verdict);
    const line = append.mock.lastCall?.[1];
    expect(line).not.toMatch(/SENTINEL|[\\/]/);
    expect(line.includes("System")).toBe(name === "System");
    expect(line.includes("llama-server.exe")).toBe(name === "llama-server.exe");
    expect(exec).not.toHaveBeenCalled();
  },
);
it.each([[pid], [pid, pid], [pid, 9876]])("checks listener ownership across address families %s", async (...owners) => {
  fixture(image, [...owners]);
  const result = await findPortHolder(19600, { requireSingleOwner: true, exists: () => false });
  expect(result?.pid ?? null).toBe(owners.includes(9876) ? null : pid);
  expect(exec).not.toHaveBeenCalled();
});
it("never retries through CIM on access denial, lookup or loader failure", async () => {
  const { calls } = fixture();
  calls.OpenProcess.mockReturnValueOnce(0n);
  expect(await readWindowsEngineIdentity(pid)).toEqual({});
  expect(calls.CloseHandle).not.toHaveBeenCalled();
  calls.GetProcessTimes.mockReturnValueOnce(0);
  expect(await readWindowsEngineIdentity(pid)).toEqual({});
  calls.QueryFullProcessImageNameW.mockImplementationOnce(() => { throw Error("SENTINEL"); });
  expect(await readWindowsEngineIdentity(pid)).toEqual({});
  expect(calls.CloseHandle).toHaveBeenCalledTimes(2);
  fixture().dlopen.mockImplementationOnce(() => { throw Error("SENTINEL"); });
  expect(await readWindowsEngineIdentity(pid)).toEqual({});
  expect(exec).not.toHaveBeenCalled();
});
it("uses the original 3000 ms CIM probe only without FFI", async () => {
  fixture().getBuiltinModule.mockReturnValue(undefined);
  exec.mockImplementation((_file, _args, _options, cb) => {
    cb(null, JSON.stringify({ pid, start, executable: image }));
    return { stdin: { end() {} } };
  });
  expect(await readWindowsEngineIdentity(pid)).toEqual({ pidStartTimeMs: start, pidExecutable: image });
  expect(exec).toHaveBeenCalledWith("powershell.exe", expect.arrayContaining([expect.stringContaining("Win32_Process")]),
    expect.objectContaining({ timeout: 3000 }), expect.anything());
});
it("rejects partial TCP tables, stale exits and broken process inventories", async () => {
  const { calls } = fixture();
  calls.GetExtendedTcpTable = () => 5;
  expect(await findPortHolder(19600, { requireSingleOwner: true })).toBeNull();
  calls.NtQuerySystemInformation = () => 0xc0000022;
  expect(() => readProcessTable()).toThrow("Windows process snapshot unavailable");
  calls.GetProcessTimes.mockImplementationOnce((_handle, _born, exit?: Buffer) => {
    exit!.writeBigUInt64LE(ticks);
    return 1;
  });
  expect(await readWindowsEngineIdentity(pid)).toEqual({});
  expect(calls.CloseHandle).toHaveBeenCalledOnce();
  expect(exec).not.toHaveBeenCalled();
});

it("keeps successful CLI stderr clean and forwards unrelated warnings even on a failed load", async () => {
  const { getBuiltinModule } = fixture();
  const emit = vi.fn();
  Object.defineProperty(process, "emitWarning", { configurable: true, writable: true, value: emit });
  const ffi = getBuiltinModule();
  const load = () => {
    process.emitWarning("FFI is an experimental feature and might change at any time", "ExperimentalWarning");
    process.emitWarning("other", "ExperimentalWarning");
    process.emitWarning("still visible", "Warning");
    return ffi;
  };
  getBuiltinModule.mockImplementationOnce(load);
  expect(await readWindowsEngineIdentity(pid)).toEqual({ pidStartTimeMs: start, pidExecutable: image });
  expect(process.emitWarning).toBe(emit);
  expect(emit.mock.calls).toEqual([["other", "ExperimentalWarning"], ["still visible", "Warning"]]);
  getBuiltinModule.mockImplementationOnce(() => { throw Error("SENTINEL"); });
  expect(await readWindowsEngineIdentity(pid)).toEqual({});
  expect(process.emitWarning).toBe(emit);
  expect(exec).not.toHaveBeenCalled();
});
