import { win32 } from "node:path";

const u = "uint32", ptr = "pointer", buf = "buffer";
const fn = (...args: string[]) => ({ arguments: args, return: u });
const kernel = {
  OpenProcess: { arguments: [u, u, u], return: ptr },
  GetProcessTimes: fn(ptr, buf, buf, buf, buf),
  QueryFullProcessImageNameW: fn(ptr, u, buf, buf),
  CloseHandle: fn(ptr),
};
const tcp = { GetExtendedTcpTable: fn(buf, buf, u, u, u, u) };
const system = { NtQuerySystemInformation: fn(u, buf, u, buf) };
type Args = (number | bigint | Buffer)[];
type Api<T> = { [K in keyof T]: (...args: Args) => K extends "OpenProcess" ? bigint : number };
type Ffi = {
  dlopen<T>(name: string, definitions: T): { functions: Api<T> };
  getRawPointer(data: Buffer): bigint;
};

// Cache bindings, never process evidence. Only absence of node:ffi selects legacy probes.
const bindings = new WeakMap<Ffi, ReturnType<typeof bind>>();
function bind(ffi: Ffi) {
  const termination = { TerminateProcess: fn(ptr, u) };
  let stop: Api<typeof termination>;
  let k: Api<typeof kernel>, ip: Api<typeof tcp>, nt: Api<typeof system>;
  return {
    termination: () => stop ??= ffi.dlopen("kernel32.dll", termination).functions,
    kernel: () => k ??= ffi.dlopen("kernel32.dll", kernel).functions,
    tcp: () => ip ??= ffi.dlopen("iphlpapi.dll", tcp).functions,
    system: () => nt ??= ffi.dlopen("ntdll.dll", system).functions,
    address: (data: Buffer) => ffi.getRawPointer(data),
  };
}
// The first synchronous load emits a banner even for a successful, silent
// CLI boundary check. Filter only that exact notice on the loading stack.
// Never change warning listeners, child flags, or the user's trace mode.
const initialized = new WeakSet<typeof process.getBuiltinModule>();
export function loadFfi() {
  const load = process.getBuiltinModule;
  if (initialized.has(load) || process.execArgv.includes("--trace-warnings") ||
      process.env.NODE_OPTIONS?.includes("--trace-warnings")) return load("node:ffi");
  const original = process.emitWarning;
  try {
    process.emitWarning = ((...args: unknown[]) => {
      if (args[0] === "FFI is an experimental feature and might change at any time" &&
          args[1] === "ExperimentalWarning") return;
      Reflect.apply(original, process, args);
    }) as typeof process.emitWarning;
    const module = load("node:ffi");
    initialized.add(load);
    return module;
  } finally { process.emitWarning = original; }
}
function native() {
  if (process.platform !== "win32") return;
  const ffi = loadFfi() as unknown as Ffi | undefined;
  if (!ffi) return;
  if (process.arch !== "x64" && process.arch !== "arm64") throw Error("Unsupported Windows ABI");
  const api = bindings.get(ffi) ?? bind(ffi);
  bindings.set(ffi, api);
  return api;
}

// undefined: use the existing probe. null: native evidence unavailable, including
// access denied. Never combine a protected process's PID with a later CIM row.
export function windowsProcess(pid: number, timeoutMs = 3000) {
  try {
    const api = native();
    if (!api) return undefined;
    if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0xffffffff || timeoutMs <= 0) return null;
    const deadline = performance.now() + timeoutMs;
    const k = api.kernel();
    const handle = k.OpenProcess(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
    if (!handle) return null;
    try {
      const born = Buffer.alloc(8), exit = Buffer.alloc(8);
      if (!k.GetProcessTimes(handle, born, exit, Buffer.alloc(8), Buffer.alloc(8)) || exit.readBigUInt64LE()) return null;
      const start = Number(born.readBigUInt64LE() / 10000n - 11644473600000n);
      const path = Buffer.alloc(65536), size = Buffer.alloc(4);
      size.writeUInt32LE(path.length / 2);
      if (start <= 0 || !k.QueryFullProcessImageNameW(handle, 0, path, size)) return null;
      const length = size.readUInt32LE();
      if (!length || length >= path.length / 2 || performance.now() >= deadline) return null;
      const image = path.toString("utf16le", 0, length * 2);
      if (!win32.isAbsolute(image) || image.includes("\0")) return null;
      return { pidStartTimeMs: start, pidExecutable: image };
    } finally { k.CloseHandle(handle); }
  } catch { return null; }
}

export function windowsCore(pid: number) {
  const row = windowsProcess(pid, 2000);
  if (!row) return row;
  const name = win32.basename(row.pidExecutable).replace(/\.exe$/i, "").trim().toLowerCase();
  return name ? { ...row, pidExecutable: name } : null;
}

// MIB_TCP[6]ROW_OWNER_PID. Consider all local addresses (including wildcard)
// and both families. A failed second lookup cannot prove an exclusive owner.
export function windowsListeners(port: number): number[] | undefined {
  try {
    const api = native();
    if (!api) return undefined;
    const owners: number[] = [];
    const deadline = performance.now() + 3000;
    for (const [family, stride, state, localPort] of [[2, 24, 0, 8], [23, 56, 48, 20]] as const) {
      for (let capacity = 65536; ; capacity *= 2) {
        if (capacity > 16 * 1024 * 1024 || performance.now() >= deadline) return [];
        const table = Buffer.alloc(capacity), size = Buffer.alloc(4);
        size.writeUInt32LE(capacity);
        const code = api.tcp().GetExtendedTcpTable(table, size, 1, family, 3, 0);
        if (code === 122) continue; // ERROR_INSUFFICIENT_BUFFER
        const count = table.readUInt32LE();
        if (code || size.readUInt32LE() > capacity || 4 + stride * count > size.readUInt32LE()) return [];
        for (let i = 0, offset = 4; i < count; i++, offset += stride) {
          if (table.readUInt32LE(offset + state) === 2 && table.readUInt16BE(offset + localPort) === port)
            owners.push(table.readUInt32LE(offset + stride - 4));
        }
        break;
      }
    }
    return performance.now() < deadline ? owners : [];
  } catch { return []; }
}

type Entry = { pid: number; ppid: number; startTime: string };
const unavailable = () => Error("Windows process snapshot unavailable");

// SystemProcessInformation (5) captures PID, parent and creation in one census.
// Toolhelp + OpenProcess per PID could mix generations and omit protected
// ancestors. Read only the fixed 64-bit prefix, never dereference image pointers.
export function windowsProcessTable(): Map<number, Entry> | undefined {
  return snapshot()?.result;
}

// Only fixed labels may reach the stop log. This is a later observation, never
// evidence about the handle that failed or the identity of a recorded PID.
const labels = ["System", "Registry", "Secure System", "Memory Compression",
  "lsass.exe", "csrss.exe", "services.exe", "svchost.exe", "wininit.exe",
  "winlogon.exe", "MsMpEng.exe", "llama-server.exe"];
export function windowsStopLabel(pid: number): string | undefined {
  try { return snapshot(pid)?.label; } catch { return undefined; }
}

function snapshot(labelPid?: number) {
  try {
    const api = native();
    if (!api) return undefined;
    const result = new Map<number, Entry>();
    for (let capacity = 1024 * 1024; capacity <= 64 * 1024 * 1024; capacity *= 2) {
      const data = Buffer.alloc(capacity), size = Buffer.alloc(4);
      const status = api.system().NtQuerySystemInformation(5, data, capacity, size);
      if (status === 0xc0000004) continue; // STATUS_INFO_LENGTH_MISMATCH
      const length = size.readUInt32LE();
      if (status || length > capacity) throw unavailable();
      let label: string | undefined;
      for (let pos = 0; pos + 256 <= length;) {
        const next = data.readUInt32LE(pos);
        const pid = Number(data.readBigUInt64LE(pos + 80));
        const ppid = Number(data.readBigUInt64LE(pos + 88));
        const born = data.readBigInt64LE(pos + 32);
        if (pid > 0xffffffff || ppid > 0xffffffff || result.has(pid) || born < 0n || (pid && !born)) throw unavailable();
        // DMTF has six fractional digits, FILETIME seven.
        result.set(pid, { pid, ppid, startTime: String(born / 10n * 10n) });
        if (pid === labelPid) {
          // UNICODE_STRING.Buffer must point inside this entry. Convert it
          // to a checked offset, never read memory through a native pointer.
          const bytes = data.readUInt16LE(pos + 56);
          const offset = Number(data.readBigUInt64LE(pos + 64) - api.address(data));
          const end = next ? pos + next : length;
          if (bytes && bytes <= 64 && !(bytes % 2) && bytes <= data.readUInt16LE(pos + 58) &&
              offset >= pos + 256 && !(offset % 2) && offset + bytes <= end && end <= length) {
            const name = data.toString("utf16le", offset, offset + bytes);
            label = labels.find(candidate => candidate.toLowerCase() === name.toLowerCase());
          }
        }
        if (!next) return { result, label };
        if (next < 256 || next % 8) throw unavailable();
        pos += next;
      }
      break;
    }
  } catch { /* No partial census or native diagnostics on the wire. */ }
  throw unavailable();
}

// Keep a PID from being recycled while its shell has exited but descendants
// still own the pipes, or while taskkill is starting. No census on launch.
// Read creation time lazily, only when a hook actually needs cancellation.
export function holdWindowsProcess(pid: number) {
  try {
    const api = native();
    const k = api?.kernel();
    if (!api || !k || !Number.isSafeInteger(pid) || pid <= 0 || pid > 0xffffffff) return;
    const handle = k.OpenProcess(0x1001, 0, pid); // QUERY_LIMITED_INFORMATION | TERMINATE
    if (!handle) return;
    return {
      get startTime() {
        const born = Buffer.alloc(8);
        if (!k.GetProcessTimes(handle, born, Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8))) throw unavailable();
        return String(born.readBigUInt64LE() / 10n * 10n);
      },
      terminate: () => Boolean(api.termination().TerminateProcess(handle, 1)),
      close: () => { k.CloseHandle(handle); },
    };
  } catch { return undefined; }
}
