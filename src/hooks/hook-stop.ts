import type { ChildProcess } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { holdWindowsProcess, windowsProcessTable } from "../native/windows-process.js";
import { killProcessTree } from "../sandbox/kill-process-tree.js";

type Held = NonNullable<ReturnType<typeof holdWindowsProcess>>;
const LIMIT_MS = 2500;

/** Linux signal 0 can still succeed while PID 1 has yet to reap the group. */
function onlyZombies(pgid: number): boolean {
  try {
    let seen = false;
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      let stat;
      try { stat = readFileSync(`/proc/${name}/stat`, "utf8"); }
      catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ESRCH") continue;
        return false;
      }
      // The command name can itself contain spaces and closing parentheses.
      const end = stat.lastIndexOf(")");
      if (end < 0) return false;
      const [state, , group] = stat.slice(end + 2).split(" ");
      if (Number(group) !== pgid) continue;
      if (state !== "Z" && state !== "X") return false;
      seen = true;
    }
    return seen;
  } catch { return false; }
}

/** Cleanup owns its timers even after the caller has returned on abort. */
export function stopHook(child: ChildProcess, root: Held | undefined, complete: (confirmed: boolean) => void) {
  const pid = child.pid;
  if (!pid) return complete(false);
  const held = new Map<number, Held>();
  let finished = false;
  let shellClosed = false;
  let previousZombies = false;
  let nextScan = 0;
  function onClose() { shellClosed = true; }
  let timer: NodeJS.Timeout | undefined;
  let escalation: NodeJS.Timeout | undefined;
  const deadline = setTimeout(() => finish(false), LIMIT_MS);
  function finish(ok: boolean) {
    if (finished) return;
    finished = true;
    clearTimeout(deadline);
    clearTimeout(timer);
    clearTimeout(escalation);
    child.removeListener("close", onClose);
    process.removeListener("exit", forceGroup);
    for (const handle of held.values()) handle.close();
    complete(ok);
  }

  function signal(sig: NodeJS.Signals | 0) {
    try { process.kill(-pid!, sig); return "sent"; }
    catch (error) { return (error as NodeJS.ErrnoException).code === "ESRCH" ? "gone" : "unknown"; }
  }
  function checkGroup() {
    const status = signal(0);
    if (status === "gone") return finish(true);
    if (status !== "sent") previousZombies = false;
    else if (shellClosed && performance.now() >= nextScan) {
      // A child could have been born during enumeration. Check again on
      // the next poll, backing off on live members or incomplete evidence.
      const zombies = onlyZombies(pid!);
      if (zombies && previousZombies) return finish(true);
      previousZombies = zombies;
      nextScan = zombies ? 0 : performance.now() + 250;
    }
    timer = setTimeout(checkGroup, 25);
  }
  function forceGroup() {
    // The group may have disappeared since the last poll. Never signal it
    // again once we have seen ESRCH, even if the group ID gets reused.
    process.removeListener("exit", forceGroup);
    nextScan = 0;
    if (signal(0) === "gone" || signal("SIGKILL") === "gone") finish(true);
  }
  if (process.platform !== "win32") {
    if (signal("SIGTERM") === "gone") return finish(true);
    if (process.platform === "linux") child.once("close", onClose);
    process.once("exit", forceGroup);
    escalation = setTimeout(forceGroup, 2000);
    checkGroup();
    return;
  }

  // taskkill can spend the entire grace period starting up. Prefer a
  // synchronous stop through verified handles when native evidence exists.
  // Reserve /T for a live shell without a usable native census. Its status
  // alone (including 128) cannot certify this topology.
  function fallback() {
    if (child.exitCode != null || child.signalCode != null) return finish(false);
    killProcessTree(child, { force: true, taskkillTimeoutMs: 2200, onTreeKilled: () => finish(false) });
  }
  if (!root) return fallback();
  held.set(pid, root);
  let uncertain = false;
  const signalled = new Set<number>();

  function sweep() {
    if (finished) return;
    let table;
    try { table = windowsProcessTable(); } catch { /* No partial census. */ }
    if (!table) return signalled.size ? finish(false) : fallback();

    // Held process objects outlive exit. Keep walking from these identities
    // even when an intermediate parent vanishes between snapshots.
    const children = new Map<number, number[]>();
    for (const row of table.values()) {
      if (!row.pid || row.pid === row.ppid) continue;
      const list = children.get(row.ppid) ?? [];
      list.push(row.pid);
      children.set(row.ppid, list);
    }
    let live = false;
    try {
      // Map iteration includes newly held descendants, parent first.
      for (const [id, handle] of held) {
        const born = handle.startTime;
        const row = table.get(id);
        if (row && row.startTime !== born) return finish(false);
        if (row && !signalled.has(id)) {
          if (!handle.terminate()) uncertain = true;
          signalled.add(id);
        }
        live ||= Boolean(row);
        for (const childId of children.get(id) ?? []) {
          const start = table.get(childId)!.startTime;
          if (held.has(childId) || BigInt(start) < BigInt(born)) continue;
          const next = holdWindowsProcess(childId);
          if (!next) { uncertain = true; continue; }
          held.set(childId, next);
          if (next.startTime !== start) {
            held.delete(childId);
            next.close();
            uncertain = true;
            continue;
          }
        }
      }
    } catch { return finish(false); }
    if (!live) return finish(!uncertain && signalled.size > 0);
    timer = setTimeout(sweep, 25);
  }
  sweep();
}
