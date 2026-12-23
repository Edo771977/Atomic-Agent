import { execFileSync } from "node:child_process";
import { windowsProcessTable } from "../native/windows-process.js";

export type ProcessIdentity = { pid: number; parent: number; birth: string };

export function birthMs(value: string): number | undefined {
  const cim = /^\/Date\((\d+)\)\/$/.exec(value);
  let ms: number;
  if (cim) ms = Number(cim[1]);
  else {
    if (!/^\d{1,19}$/.test(value)) return;
    const ticks = BigInt(value);
    if (ticks > 0x7fffffffffffffffn) return;
    ms = Number(ticks / 10000n - 11644473600000n);
  }
  return Number.isSafeInteger(ms) && ms > 0 ? ms : undefined;
}

export function nativeRows(read = windowsProcessTable): ProcessIdentity[] {
  const table = read();
  if (!table?.size) throw Error("Native process inventory unavailable");
  return Array.from(table.values(), ({ pid, ppid, startTime }) => ({ pid, parent: ppid, birth: startTime }));
}

export function cimRows(): ProcessIdentity[] {
  const script = "$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CreationDate | ConvertTo-Json -Compress";
  const data = JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", windowsHide: true })) as { ProcessId: number; ParentProcessId: number; CreationDate: string }[];
  if (!Array.isArray(data) || !data.length) throw Error("CIM inventory unavailable");
  return data.map(({ ProcessId: pid, ParentProcessId: parent, CreationDate: birth }) => {
    if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(parent) || !birthMs(birth)) throw Error("Incomplete CIM inventory");
    return { pid, parent, birth };
  });
}

// Sandwich CIM between native snapshots. A stable identity missing in CIM is
// an error. A CIM-only process must have started during this measurement.
export function compareInventories(before: ProcessIdentity[], cim: ProcessIdentity[], after: ProcessIdentity[], start = 0) {
  const first = new Map(before.map(row => [row.pid, row]));
  const last = new Map(after.map(row => [row.pid, row]));
  const middle = new Map(cim.map(row => [row.pid, row]));
  if (!middle.size || middle.size !== cim.length) throw Error("Invalid CIM inventory");
  let common = 0, exited = 0, born = 0;
  for (const row of before) {
    const current = last.get(row.pid);
    const observed = middle.get(row.pid);
    if (current?.birth === row.birth && !observed) throw Error("Stable process missing in CIM");
    if (!observed || birthMs(observed.birth) !== birthMs(row.birth)) exited++;
  }
  for (const row of cim) {
    const previous = first.get(row.pid), next = last.get(row.pid);
    const ms = birthMs(row.birth);
    if (!ms) throw Error("Missing process birth");
    const sameBefore = previous && birthMs(previous.birth) === ms;
    const sameAfter = next && birthMs(next.birth) === ms;
    if ((sameBefore && previous.parent !== row.parent) || (sameAfter && next.parent !== row.parent))
      throw Error("Native/CIM parent mismatch");
    if (sameBefore) common++;
    else {
      // PID reuse is possible even within one CIM call. Never excuse a
      // disagreement for a process present across the entire observation.
      if (ms < start || (previous && (!sameAfter || next.birth === previous.birth)))
        throw Error("Native/CIM birth mismatch");
      born++;
    }
    if (next && !sameAfter && (!sameBefore || birthMs(next.birth)! < start))
      throw Error("CIM/native birth mismatch");
  }
  return { common, exited, born };
}

export function residualRows(owned: ProcessIdentity[], rows: ProcessIdentity[]) {
  const live = new Map(rows.map(row => [row.pid, row.birth]));
  return owned.filter(row => live.get(row.pid) === row.birth);
}
