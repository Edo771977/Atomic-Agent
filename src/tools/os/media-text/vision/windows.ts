import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { JOB_KILL_ON_CLOSE, JOB_LIST_ATTRIBUTE } from "../../../../sandbox/tool-windows-job-api.js";
import { startupOutput, type Child, type Launch } from "./child.js";
import { Refusal, windowsFfiRequired } from "./transport.js";

// Node builds without native FFI cannot attest the peer or contain the child.
type Native = (...args: (Buffer | number | bigint)[]) => number;
type Ffi = {
  dlopen(name: string, definitions: object): { functions: Record<string, Native> };
  getRawPointer(value: Buffer): bigint;
};
const ptr = "pointer", buf = "buffer", u = "uint32";
const fn = (...args: string[]) => ({ arguments: args, return: u });
const handle = (...args: string[]) => ({ arguments: args, return: ptr });
const kernel = {
  CreateJobObjectW: handle(ptr, ptr), SetInformationJobObject: fn(ptr, u, buf, u),
  CloseHandle: fn(ptr), WaitForSingleObject: fn(ptr, u),
  CreateFileW: handle(buf, u, u, ptr, u, u, ptr),
  InitializeProcThreadAttributeList: fn(ptr, u, u, buf),
  UpdateProcThreadAttribute: fn(buf, u, "uint64", buf, "uint64", ptr, ptr),
  DeleteProcThreadAttributeList: { arguments: [buf], return: "void" },
  CreateProcessW: fn(buf, buf, ptr, ptr, u, u, buf, buf, buf, buf),
  SetHandleInformation: fn(ptr, u, u),
  CreatePipe: fn(buf, buf, buf, u), PeekNamedPipe: fn(ptr, ptr, u, ptr, buf, ptr),
  ReadFile: fn(ptr, buf, u, buf, ptr),
};
type Api = { [K in keyof typeof kernel]: K extends "CreateJobObjectW" | "CreateFileW"
  ? (...args: Parameters<Native>) => bigint : Native } & { address: Ffi["getRawPointer"]; tcp: Native };
let loaded: Api | undefined;
function api() {
  if (loaded) return loaded;
  const ffi = process.getBuiltinModule("node:ffi") as unknown as Ffi | undefined;
  if (process.arch !== "x64") throw new Refusal("unavailable");
  if (!ffi) throw new Refusal("unavailable", windowsFfiRequired);
  const lib = ffi.dlopen("kernel32.dll", kernel);
  const ip = ffi.dlopen("iphlpapi.dll", { GetExtendedTcpTable: fn(buf, buf, u, u, u, u) });
  loaded = { ...lib.functions, address: ffi.getRawPointer, tcp: ip.functions.GetExtendedTcpTable } as Api;
  return loaded;
}

export function windowsOwner(table: Buffer, port: number, peer?: number) {
  let listener: number | undefined;
  let connected: number | undefined;
  for (let i = 0; i < table.readUInt32LE(); i++) {
    // MIB_TCPROW_OWNER_PID. Ports occupy the first two bytes in network order.
    const offset = 4 + 24 * i;
    if (table.readUInt32BE(offset + 4) !== 0x7f000001 || table.readUInt16BE(offset + 8) !== port) continue;
    const state = table.readUInt32LE(offset);
    const pid = table.readUInt32LE(offset + 20);
    if (state === 2) {
      if (listener !== undefined) return 0;
      listener = pid;
    }
    if (state === 5 && table.readUInt32BE(offset + 12) === 0x7f000001 && table.readUInt16BE(offset + 16) === peer) {
      if (connected !== undefined) return 0;
      connected = pid;
    }
  }
  if (peer !== undefined && connected === undefined) return undefined;
  return peer === undefined || connected === listener ? listener : 0;
}

export function readWindowsOwner(port: number, peer?: number) {
  const size = Buffer.alloc(4);
  for (let length = 65536; length <= 16 * 1024 * 1024; length *= 2) {
    size.writeUInt32LE(length);
    const table = Buffer.alloc(length);
    const code = api().tcp(table, size, 0, 2, 5, 0);
    if (!code) return windowsOwner(table, port, peer);
    if (code !== 122) break;
  }
  throw new Refusal("identity");
}

const wide = (s: string) => Buffer.from(s + "\0", "utf16le");
export function lockBinary(binary: string) {
  const k = api();
  const file = k.CreateFileW(wide(binary), 0x80000000, 1, 0n, 3, 0, 0n);
  if (!file || BigInt.asIntN(64, file) === -1n) throw new Refusal("identity");
  return () => k.CloseHandle(file);
}

function requireSuccess(value: unknown): asserts value {
  if (!value) throw new Refusal("unavailable");
}

export function launchWindows({ binary, args, env }: Launch, k = api(), observeReadHandle?: (handle: bigint) => void): Child {
  if ([binary, ...args].some(arg => arg.includes('"') || arg.endsWith("\\") || arg.includes("\0"))) throw new Refusal("identity");
  const job = k.CreateJobObjectW(0n, 0n);
  requireSuccess(job);
  const read = Buffer.alloc(8), write = Buffer.alloc(8), size = Buffer.alloc(8);
  const info = Buffer.alloc(24);
  let attrs: Buffer | undefined;
  try {
    const limits = Buffer.alloc(144);
    limits.writeUInt32LE(JOB_KILL_ON_CLOSE, 16);
    requireSuccess(k.SetInformationJobObject(job, 9, limits, 144));
    const security = Buffer.alloc(24);
    security.writeUInt32LE(24);
    security.writeUInt32LE(1, 16);
    requireSuccess(k.CreatePipe(read, write, security, 65536));
    requireSuccess(k.SetHandleInformation(read.readBigUInt64LE(), 1, 0));
    observeReadHandle?.(read.readBigUInt64LE());
    k.InitializeProcThreadAttributeList(0n, 2, 0, size);
    const storage = Buffer.alloc(Number(size.readBigUInt64LE()));
    requireSuccess(k.InitializeProcThreadAttributeList(k.address(storage), 2, 0, size));
    attrs = storage;
    const jobs = Buffer.alloc(8);
    jobs.writeBigUInt64LE(job);
    // JOB_LIST and HANDLE_LIST: job assignment at birth, inherit only stderr.
    requireSuccess(k.UpdateProcThreadAttribute(attrs, 0, BigInt(JOB_LIST_ATTRIBUTE), jobs, 8n, 0n, 0n));
    requireSuccess(k.UpdateProcThreadAttribute(attrs, 0, 0x20002n, write, 8n, 0n, 0n));
    const startup = Buffer.alloc(112);
    startup.writeUInt32LE(112);
    startup.writeUInt32LE(0x100, 60);
    write.copy(startup, 96);
    startup.writeBigUInt64LE(k.address(attrs), 104);
    const block = wide(Object.entries({ ...env, ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) }).map(([key, v]) => key + "=" + v + "\0").join(""));
    const command = [binary, ...args].map(arg => '"' + arg + '"').join(" ");
    requireSuccess(k.CreateProcessW(wide(binary), wide(command), 0n, 0n, 1, 0x08080400, block, wide(dirname(binary)), startup, info));
    k.CloseHandle(info.readBigUInt64LE(8));
    return monitor(k, job, info.readBigUInt64LE(), info.readUInt32LE(16), read.readBigUInt64LE());
  } catch (error) {
    k.CloseHandle(job);
    if (read.readBigUInt64LE()) k.CloseHandle(read.readBigUInt64LE());
    throw error;
  } finally {
    if (attrs) k.DeleteProcThreadAttributeList(attrs);
    if (write.readBigUInt64LE()) k.CloseHandle(write.readBigUInt64LE());
  }
}

function monitor(k: Api, job: bigint, processHandle: bigint, pid: number, pipe: bigint): Child {
  const output = startupOutput();
  const count = Buffer.alloc(4), bytes = Buffer.alloc(8192);
  function drain() {
    for (let n = 0; n < 16 && k.PeekNamedPipe(pipe, 0n, 0, 0n, count, 0n) && count.readUInt32LE(); n++) {
      if (!k.ReadFile(pipe, bytes, Math.min(bytes.length, count.readUInt32LE()), count, 0n)) break;
      output.add(bytes.subarray(0, count.readUInt32LE()));
    }
  }
  const timer = setInterval(drain, 20);
  let closed = false;
  const alive = () => !closed && k.WaitForSingleObject(processHandle, 0) === 258;
  return {
    pid, alive, ready: output.ready,
    memory() { if (!closed) drain(); return output.memory(); },
    async stop() {
      k.CloseHandle(job);
      while (alive()) await delay(5);
      clearInterval(timer);
      drain();
      closed = true;
      k.CloseHandle(pipe);
      k.CloseHandle(processHandle);
      output.ready();
    },
  };
}
