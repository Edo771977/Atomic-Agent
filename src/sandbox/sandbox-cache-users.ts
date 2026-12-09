/** Host-only census. Unknown or racing evidence never authorizes reclamation. */
import { runCacheCensusCommand } from "./sandbox-cache-census-command.js";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
export interface PrivateCacheUsage { pids: ReadonlySet<number>; references: readonly string[] }
/** Host-only test scoping; production always enumerates the complete /proc. */
export interface PrivateCacheCensusHost { linuxPids?: () => readonly number[] }
export function readPrivateCacheUsage(uid: number, host: PrivateCacheCensusHost = {}): PrivateCacheUsage {
  if (process.platform === "linux") {
    const snapshot = () => {
      const rows = new Map<number, string>();
      for (const name of (host.linuxPids ? host.linuxPids().map(String) : readdirSync("/proc")).filter(name => /^[1-9]\d*$/.test(name))) {
        try {
          if (lstatSync(`/proc/${name}`).uid !== uid) continue;
          const value = readFileSync(`/proc/${name}/stat`, "utf8"), fields = value.slice(value.lastIndexOf(")") + 2).split(/\s+/);
          if (fields[0] !== "Z" && fields[0] !== "X") rows.set(Number(name), fields[19]!);
        } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT" && (error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
      }
      return rows;
    };
    const vanished = (error: unknown) => ["ENOENT", "ESRCH"].includes((error as NodeJS.ErrnoException).code ?? "");
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = snapshot(), references: string[] = [];
      if (before.size > 65536) throw Error("Cache process census too large");
      let churn = false;
      for (const pid of before.keys()) {
        try {
          // A disappearing proc entry is churn; a live same-UID EACCES is unknown.
          references.push(readFileSync(`/proc/${pid}/environ`, "utf8"), readFileSync(`/proc/${pid}/cmdline`, "utf8"), readlinkSync(`/proc/${pid}/cwd`));
          for (const fd of readdirSync(`/proc/${pid}/fd`)) {
            try { references.push(readlinkSync(`/proc/${pid}/fd/${fd}`)); }
            catch (error) { if (!vanished(error)) throw error; }
          }
        } catch (error) {
          if (!vanished(error)) throw error;
          churn = true;
        }
        if (references.length > 100000 || references.reduce((size, value) => size + Buffer.byteLength(value), 0) > 16 * 1024 * 1024) throw Error("Cache process census too large");
      }
      const after = snapshot();
      if (!churn && JSON.stringify([...before].sort()) === JSON.stringify([...after].sort())) {
        return { pids: new Set(before.keys()), references };
      }
      // Discard all references from an unstable attempt. Only churn retries;
      // access errors, malformed evidence and limits above retain the lease.
    }
    throw Error("Cache process census changed after three attempts");
  }
  throw Error("Cache process census unsupported");
}

/** Darwin probes yield the event loop; Linux retains its bounded synchronous /proc census. */
export async function readPrivateCacheUsageAsync(uid: number, host: PrivateCacheCensusHost = {}): Promise<PrivateCacheUsage> {
  if (process.platform !== "darwin") return readPrivateCacheUsage(uid, host);
  if (process.platform === "darwin") {
    const run = async (binary: string, args: string[]) => {
      const result = await runCacheCensusCommand(binary, args);
      if (result.error || result.status !== 0 || result.stderr.trim() || !result.stdout.trim()) throw Error("Cache process census unavailable");
      return result;
    };
    const args = ["eww", "-U", String(uid), "-o", "pid=,command="];
    const snapshot = async () => {
      const result = await run("/bin/ps", args);
      return result.stdout.split("\n").filter(line => {
        if (!line.trim()) return false;
        const match = /^\s*([1-9]\d*)\s/.exec(line); if (!match) throw Error("Cache process census malformed");
        return Number(match[1]) !== result.pid;
      }).sort().join("\n");
    };
    const before = await snapshot();
    const files = (await run("/usr/sbin/lsof", ["-nP", "-a", "-u", String(uid), "-Fpn"])).stdout;
    const after = await snapshot();
    if (before !== after) throw Error("Cache process census changed");
    const pids = new Set<number>();
    for (const line of before.trim().split("\n")) { const match = /^\s*([1-9]\d*)\s/.exec(line); if (!match) throw Error("Cache process census malformed"); pids.add(Number(match[1])); }
    return { pids, references: [before, files] };
  }
  throw Error("Cache process census unsupported");
}
