import { EventEmitter } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { JOB_KILL_ON_CLOSE, JOB_LIST_ATTRIBUTE } from "../../sandbox/tool-windows-job-api.js";

const ptr = "pointer", buf = "buffer", u = "uint32";
const fn = (...args: string[]) => ({ arguments: args, return: u });
const kernel = {
  CreateJobObjectW: { arguments: [ptr, ptr], return: ptr },
  SetInformationJobObject: fn(ptr, u, buf, u),
  QueryInformationJobObject: fn(ptr, u, buf, u, ptr),
  TerminateJobObject: fn(ptr, u),
  InitializeProcThreadAttributeList: fn(ptr, u, u, buf),
  UpdateProcThreadAttribute: fn(buf, u, "uint64", buf, "uint64", ptr, ptr),
  DeleteProcThreadAttributeList: { arguments: [buf], return: "void" },
  CreateProcessW: fn(buf, buf, ptr, ptr, u, u, ptr, ptr, buf, buf),
  WaitForSingleObject: fn(ptr, u),
  GetExitCodeProcess: fn(ptr, buf),
  CloseHandle: fn(ptr),
};
type Api = { [K in keyof typeof kernel]: (...args: (Buffer | number | bigint)[]) =>
  K extends "CreateJobObjectW" ? bigint : number };
type Ffi = {
  dlopen(name: string, definitions: typeof kernel): { functions: Api };
  getRawPointer(value: Buffer): bigint;
};

function requireSuccess(value: unknown): asserts value {
  if (!value) throw Error("Cannot start an isolated Windows browser job.");
}
const wide = (s: string) => Buffer.from(s + "\0", "utf16le");
const uncertain = () => Error("Windows browser shutdown uncertain. Check the agent browser before relaunching.");

export class ChromeJob extends EventEmitter {
  exitCode: number | null = null;
  readonly signalCode = null;
  private closed = false;
  private readonly watch: NodeJS.Timeout;
  private stopping?: Promise<void>;
  constructor(readonly pid: number, private readonly k: Api, private readonly job: bigint, private readonly root: bigint) {
    super();
    this.watch = setInterval(() => {
      if (!this.closed && this.k.WaitForSingleObject(this.root, 0) === 0) {
        this.observeExit();
        // Also release helpers on unexpected browser exit.
        void this.stop(3000).catch(() => { /* retained for shutdown */ });
      }
    }, 25);
  }

  private observeExit() {
    if (this.exitCode !== null) return;
    const code = Buffer.alloc(4);
    this.exitCode = this.k.GetExitCodeProcess(this.root, code) ? code.readUInt32LE() : -1;
    this.emit("exit", this.exitCode, null);
  }

  kill() {
    return !this.closed && !!this.k.TerminateJobObject(this.job, 1);
  }

  stop(graceMs: number): Promise<void> {
    return this.stopping ??= this.drain(graceMs);
  }

  private async drain(graceMs: number) {
    clearInterval(this.watch);
    const deadline = performance.now() + graceMs;
    try {
      this.kill();
      // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION.ActiveProcesses, including
      // nested sandbox jobs. Root exit alone is insufficient.
      const counts = Buffer.alloc(48);
      do {
        if (!this.k.QueryInformationJobObject(this.job, 1, counts, counts.length, 0n)) throw uncertain();
        if (counts.readUInt32LE(40) === 0 && this.k.WaitForSingleObject(this.root, 0) === 0) {
          this.observeExit();
          return;
        }
        await delay(10);
      } while (performance.now() < deadline);
      throw uncertain();
    } finally {
      this.closed = true;
      this.k.CloseHandle(this.root);
      this.k.CloseHandle(this.job);
    }
  }
}

// Assign the unnamed, non-inheritable job at creation. Assigning a running
// child by PID leaves a gap for early helpers and PID reuse.
export function launchChromeJob(executable: string, args: readonly string[]) {
  const ffi = process.getBuiltinModule("node:ffi") as unknown as Ffi | undefined;
  if (!ffi || !["x64", "arm64"].includes(process.arch)) throw Error("Windows browser launch requires 64-bit Node with node:ffi.");
  const parts = [executable, ...args];
  if (parts.some(s => /["\0]/u.test(s))) throw Error("Invalid browser argument.");
  const command = parts.map(s => '"' + s.replace(/\\+$/u, tail => tail + tail) + '"').join(" ");
  const k = ffi.dlopen("kernel32.dll", kernel).functions;
  const job = k.CreateJobObjectW(0n, 0n);
  requireSuccess(job);
  let attrs: Buffer | undefined;
  try {
    const limits = Buffer.alloc(144);
    limits.writeUInt32LE(JOB_KILL_ON_CLOSE, 16);
    requireSuccess(k.SetInformationJobObject(job, 9, limits, limits.length));
    const size = Buffer.alloc(8);
    k.InitializeProcThreadAttributeList(0n, 1, 0, size);
    const storage = Buffer.alloc(Number(size.readBigUInt64LE()));
    requireSuccess(k.InitializeProcThreadAttributeList(ffi.getRawPointer(storage), 1, 0, size));
    attrs = storage;
    const jobs = Buffer.alloc(8);
    jobs.writeBigUInt64LE(job);
    requireSuccess(k.UpdateProcThreadAttribute(storage, 0, BigInt(JOB_LIST_ATTRIBUTE), jobs, 8n, 0n, 0n));
    const startup = Buffer.alloc(112), info = Buffer.alloc(24);
    startup.writeUInt32LE(startup.length);
    startup.writeBigUInt64LE(ffi.getRawPointer(storage), 104);
    // EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW. No inherited handles.
    requireSuccess(k.CreateProcessW(wide(executable), wide(command), 0n, 0n, 0, 0x08080000, 0n, 0n, startup, info));
    k.CloseHandle(info.readBigUInt64LE(8));
    return new ChromeJob(info.readUInt32LE(16), k, job, info.readBigUInt64LE());
  } catch (error) {
    k.CloseHandle(job);
    throw error;
  } finally { if (attrs) k.DeleteProcThreadAttributeList(attrs); }
}
