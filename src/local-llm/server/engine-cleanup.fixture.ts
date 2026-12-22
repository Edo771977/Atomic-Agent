import { basename, join } from "node:path";
import { windowsListeners, windowsProcessTable } from "../../native/windows-process.js";

// Opt-in, read-only Windows observations. The handle is pinned while the
// fixture is live. A missing observation never means that a process exited.
const u = "uint32", p = "pointer", b = "buffer";
const fn = (...args: string[]) => ({ arguments: args, return: u });
const kernel = {
  CreateFileW: { arguments: [b, u, u, p, u, u, p], return: p },
  OpenProcess: { arguments: [u, u, u], return: p },
  QueryFullProcessImageNameW: fn(p, u, b, b),
  GetProcessTimes: fn(p, b, b, b, b), WaitForSingleObject: fn(p, u), CloseHandle: fn(p),
};
type Ffi = { dlopen<T>(dll: string, functions: T): { functions: {
  [K in keyof T]: (...args: (Buffer | number | bigint)[]) => K extends "CreateFileW" | "OpenProcess" ? bigint : number
} } };
export function watchEngine(dir: string, root: number, port: number) {
  if (process.platform !== "win32" || process.env.ATOMIC_AGENT_ENGINE_OBSERVE !== "1") return;
  const ffi = process.getBuiltinModule("node:ffi") as unknown as Ffi;
  const k = ffi.dlopen("kernel32.dll", kernel).functions;
  const nt = ffi.dlopen("ntdll.dll", { NtQueryInformationFile: fn(p, b, b, u, u) }).functions;
  const start = performance.now(), handles = new Map<number, bigint>();
  function users(path: string) {
    const file = k.CreateFileW(Buffer.from(path + "\0", "utf16le"), 0x100080, 7, 0n, 3, 0x02000000, 0n);
    if (!file || BigInt.asIntN(64, file) === -1n) return null;
    try {
      const out = Buffer.alloc(65536);
      // FileProcessIdsUsingFileInformation. Exclude only our query handle's PID.
      const status = nt.NtQueryInformationFile(file, Buffer.alloc(16), out, out.length, 47);
      if (status || out.readUInt32LE() >= out.length / 8) return null;
      return Array.from({ length: out.readUInt32LE() }, (_, i) => Number(out.readBigUInt64LE(8 + i * 8)))
        .filter(pid => pid !== process.pid);
    } finally { k.CloseHandle(file); }
  }
  function times(h: bigint) {
    const born = Buffer.alloc(8), exit = Buffer.alloc(8);
    if (!h || !k.GetProcessTimes(h, born, exit, Buffer.alloc(8), Buffer.alloc(8))) return null;
    return { birth: String(born.readBigUInt64LE()), exit: String(exit.readBigUInt64LE()), wait: k.WaitForSingleObject(h, 0) };
  }
  function register() {
    const table = windowsProcessTable();
    if (!table) throw Error("Missing native inventory");
    const tree = new Set([root]);
    for (const pid of tree) for (const row of table.values())
      if (row.ppid === pid && BigInt(row.startTime) >= BigInt(table.get(pid)!.startTime)) tree.add(row.pid);
    for (const pid of tree) {
      if (handles.has(pid)) continue;
      const h = k.OpenProcess(0x101000, 0, pid), id = times(h);
      if (!id || String(BigInt(id.birth) / 10n * 10n) !== table.get(pid)?.startTime) {
        if (h) k.CloseHandle(h);
        throw Error("Engine identity not confirmed");
      }
      handles.set(pid, h);
    }
  }
  function sample(phase: string) {
    if (phase === "ready") register();
    const at = performance.now() - start;
    const ids = [...handles].map(([pid, h]) => {
      const path = Buffer.alloc(65536), length = Buffer.alloc(4);
      length.writeUInt32LE(path.length / 2);
      const label = k.QueryFullProcessImageNameW(h, 0, path, length) ? basename(path.toString("utf16le", 0, length.readUInt32LE() * 2)) : null;
      return { pid, label, times: times(h) };
    });
    const directory = users(dir), backend = users(join(dir, "backend")), image = users(join(dir, "backend", "llama-server.exe"));
    const listeners = windowsListeners(port);
    console.info("ENGINE_NATIVE " + JSON.stringify({ phase, at, root, ids, directory, backend, image, listeners }));
  }
  return { sample, close() { for (const h of handles.values()) k.CloseHandle(h); } };
}
