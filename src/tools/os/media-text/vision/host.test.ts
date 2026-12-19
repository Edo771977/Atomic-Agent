import { expect, it, vi } from "vitest";
import { launchLinux, linuxOwner } from "./linux.js";
import { launchWindows, windowsOwner } from "./windows.js";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn }));
const spec = { binary: "/nested project/server", args: ["--offline"], env: { LLAMA_API_KEY: "secret", CUDA_CACHE_DISABLE: "1" } };

it("starts a private group with parent death protection and discarded stdout", async () => {
  const mock = Object.assign(new EventEmitter(), { pid: 123, stderr: new PassThrough() });
  spawn.mockReturnValue(mock);
  const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
  try {
    const child = launchLinux(spec);
    expect(spawn).toHaveBeenCalledWith("/usr/bin/setpriv", expect.arrayContaining(["--pdeathsig", "KILL", spec.binary]),
      expect.objectContaining({ detached: true, stdio: ["ignore", "ignore", "pipe"], env: expect.not.objectContaining({ HTTP_PROXY: expect.anything() }) }));
    mock.stderr.write("private CUDA error: out of memory");
    expect(child.memory()).toBe(true);
    const stopped = child.stop();
    expect(kill).toHaveBeenCalledWith(-123, "SIGKILL");
    mock.emit("exit", 1);
    mock.emit("close", 1);
    await stopped;
  } finally { kill.mockRestore(); }
});

it("requires both Linux socket inodes on the child", async () => {
  const rows = "0: 0100007F:1234 00000000:0000 0A 0 0 0 0 0 33\n1: 0100007F:1234 0100007F:1235 01 0 0 0 0 0 34";
  expect(linuxOwner(rows, new Set(["33", "34"]), 123, 4660, 4661)).toBe(123);
  // ESTABLISHED can precede accept(2), when the socket has no inode yet.
  expect(linuxOwner(rows.replace("0 34", "0 0"), new Set(["33"]), 123, 4660, 4661)).toBeUndefined();
  for (const id of ["33", "34"]) expect(linuxOwner(rows, new Set([id]), 123, 4660, 4661)).not.toBe(123);
});
it("requires the Windows listener and accepted connection to have one owner", () => {
  const rows = Buffer.alloc(52);
  rows.writeUInt32LE(2);
  for (const offset of [4, 28]) {
    rows.writeUInt32LE(offset === 4 ? 2 : 5, offset);
    rows.writeUInt32BE(0x7f000001, offset + 4);
    rows.writeUInt16BE(4660, offset + 8);
    rows.writeUInt32LE(123, offset + 20);
  }
  rows.writeUInt32BE(0x7f000001, 40);
  rows.writeUInt16BE(4661, 44);
  expect(windowsOwner(rows, 4660, 4661)).toBe(123);
  rows.writeUInt32LE(124, 48);
  expect(windowsOwner(rows, 4660, 4661)).not.toBe(123);
});

it("fails closed when the kill-on-close job cannot be armed", () => {
  const api = {
    CreateJobObjectW: vi.fn(() => 1n), SetInformationJobObject: vi.fn((..._args: unknown[]) => 0),
    CloseHandle: vi.fn(), CreateProcessW: vi.fn()
  };
  expect(() => launchWindows(spec, api as never)).toThrow();
  expect(api.SetInformationJobObject).toHaveBeenCalledWith(1n, 9, expect.any(Buffer), 144);
  expect(api.SetInformationJobObject.mock.calls[0]?.at(2) as unknown as Buffer).toEqual(
    Buffer.concat([Buffer.alloc(17), Buffer.of(32), Buffer.alloc(126)]));
  expect(api.CloseHandle).toHaveBeenCalledWith(1n);
  expect(api.CreateProcessW).not.toHaveBeenCalled();
});
