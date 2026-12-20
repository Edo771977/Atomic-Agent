// WDDM can satisfy a CUDA allocation by paging. Query the driver directly,
// without spawning a utility from PATH or relying on a chat session record.
type Native = (...args: (Buffer | number | bigint)[]) => number;
type Ffi = { dlopen(path: string, definitions: object): { functions: Record<string, Native> } };
const fn = (...args: string[]) => ({ arguments: args, return: "uint32" });

function driverPath(ffi: Ffi) {
  if (process.platform === "linux") return "/usr/lib/x86_64-linux-gnu/libnvidia-ml.so.1";
  if (process.platform !== "win32") return;
  const kernel = ffi.dlopen("kernel32.dll", { GetSystemDirectoryW: fn("buffer", "uint32") });
  const path = Buffer.alloc(65536);
  const size = kernel.functions.GetSystemDirectoryW!(path, path.length / 2);
  if (size && size < path.length / 2) return path.toString("utf16le", 0, size * 2) + "\\nvml.dll";
}

export function freeVideoBytes(): bigint | undefined {
  try {
    const ffi = process.getBuiltinModule("node:ffi") as unknown as Ffi | undefined;
    if (!ffi || process.arch !== "x64") return;
    const path = driverPath(ffi);
    if (!path) return;
    const api = ffi.dlopen(path, {
      nvmlInit_v2: fn(), nvmlShutdown: fn(), nvmlDeviceGetCount_v2: fn("buffer"),
      nvmlDeviceGetHandleByIndex_v2: fn("uint32", "buffer"),
      nvmlDeviceGetMemoryInfo: fn("pointer", "buffer"),
    }).functions;
    if (api.nvmlInit_v2!() !== 0) return;
    try {
      // NVML and CUDA device order need not match on multi-GPU hosts.
      const count = Buffer.alloc(4), device = Buffer.alloc(8), info = Buffer.alloc(24);
      if (api.nvmlDeviceGetCount_v2!(count) || count.readUInt32LE() !== 1) return;
      if (api.nvmlDeviceGetHandleByIndex_v2!(0, device)) return;
      if (api.nvmlDeviceGetMemoryInfo!(device.readBigUInt64LE(), info)) return;
      // nvmlMemory_t v1: total, free and used, in bytes.
      const free = info.readBigUInt64LE(8);
      if (info.readBigUInt64LE() > 0n && free <= info.readBigUInt64LE()) return free;
    } finally { api.nvmlShutdown!(); }
  } catch { /* Without an unambiguous reading, preserve the native startup checks. */ }
}
