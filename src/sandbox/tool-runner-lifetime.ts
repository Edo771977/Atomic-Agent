import { readFileSync, readdirSync } from "node:fs";
import { parseLinuxProcessStat } from "./tool-process-identity.js";

interface LinuxChildrenIO {
  readText: (path: string) => string;
  list: (path: string) => string[];
}

/** A negative whole-/proc snapshot is insufficient while descendants can fork. */
export function linuxRunnerHasChildren(initialChildren: ReadonlySet<string>, io: LinuxChildrenIO = {
  readText: path => readFileSync(path, "utf8"), list: path => readdirSync(path),
}): boolean {
  try {
    const boot = io.readText("/proc/sys/kernel/random/boot_id").trim();
    const children = () => {
      // Include every runner thread's kernel child list, including adopted
      // children born after the whole-/proc enumeration began.
      const tasks = io.list(`/proc/${process.pid}/task`).filter(name => /^\d+$/.test(name)).sort();
      if (!tasks.length) throw new Error("Runner task identity unavailable");
      const pids = [...new Set(tasks.flatMap(tid => io.readText(`/proc/${process.pid}/task/${tid}/children`).trim().split(/\s+/).filter(Boolean)))].sort();
      if (pids.some(pid => !/^[1-9]\d*$/.test(pid))) throw new Error("Invalid kernel child identity");
      return { pids, key: JSON.stringify([tasks, pids]) };
    };
    const before = children();
    for (const pid of before.pids) {
      const stat = io.readText(`/proc/${pid}/stat`);
      const fields = stat.slice(stat.lastIndexOf(")") + 2).trim().split(/\s+/);
      if (fields.length < 20) throw new Error("Incomplete kernel child identity");
      // Adopted zombies need not be reaped by Node. They cannot fork and must
      // not keep an otherwise completed execution alive forever.
      if (fields[0] === "Z" || fields[0] === "X") {
        // A zombie group leader can still have live threads. Only an exited
        // single-task child is unable to create further descendants.
        const tasks = io.list(`/proc/${pid}/task`);
        if (tasks.length !== 1 || tasks[0] !== pid) return true;
        continue;
      }
      const child = parseLinuxProcessStat(Number(pid), stat, boot);
      if (!initialChildren.has(`${child.pid}:${child.startTime}`)) return true;
    }
    // A parent may turn zombie while its new child is being adopted. Require
    // the kernel lists to agree around the state reads before cleanup.
    return before.key !== children().key;
  } catch {
    // Missing/racing/unreadable evidence is not proof of completion. Retain the
    // runner and attestation and retry on the existing cancellable poll.
    return true;
  }
}
