import { spawn } from "node:child_process";
import { readFile, readdir, readlink } from "node:fs/promises";
import { dirname } from "node:path";
import { startupOutput, type Child, type Launch } from "./child.js";

export function launchLinux({ binary, args, env }: Launch): Child {
  const output = startupOutput();
  // No interpolation. Check for death before prctl took effect, then exec
  // through both wrappers so the PID stays the one returned by spawn.
  const child = spawn("/usr/bin/setpriv", ["--pdeathsig", "KILL", "/bin/sh", "-c",
    'test "$PPID" = "$1" || exit 1; shift; exec "$@"', "vision", String(process.pid),
    "/usr/bin/env", "LD_LIBRARY_PATH=" + dirname(binary), binary, ...args],
    { detached: true, cwd: dirname(binary), env, stdio: ["ignore", "ignore", "pipe"] });
  child.stderr.on("data", output.add);
  let live = !!child.pid;
  child.once("error", () => { live = false; });
  child.once("exit", () => { live = false; });
  const closed = new Promise<void>(resolve => child.once("close", () => resolve()));
  return {
    pid: child.pid ?? 0, alive: () => live, ...output,
    async stop() {
      if (live && child.pid && child.exitCode == null && child.signalCode == null) {
        try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
      }
      await closed;
      output.ready();
    },
  };
}

export function linuxOwner(table: string, fds: Set<string>, pid: number, port: number, peer?: number) {
  const endpoint = (p: number) => "0100007F:" + p.toString(16).padStart(4, "0").toUpperCase();
  const rows = table.trim().split("\n").map(line => line.trim().split(/\s+/)).filter(row => row[1] === endpoint(port));
  const listeners = rows.filter(row => row[3] === "0A");
  const peers = rows.filter(row => row[3] === "01" && peer && row[2] === endpoint(peer));
  if (!listeners.length) return undefined;
  const owned = (list: string[][]) => list.length === 1 && fds.has(list[0]![9]!);
  // A SYN has completed but accept(2) has not yet installed the fd.
  if (owned(listeners) && peer && (!peers.length || (peers.length === 1 && peers[0]![9] === "0"))) return undefined;
  return owned(listeners) && (peer === undefined || owned(peers)) ? pid : 0;
}

export async function readLinuxOwner(pid: number, port: number, peer?: number) {
  const dir = "/proc/" + pid + "/fd";
  const table = await readFile("/proc/net/tcp", "utf8");
  const fds = new Set<string>();
  await Promise.all((await readdir(dir)).map(async name => {
    const link = await readlink(dir + "/" + name).catch(() => "");
    const inode = /^socket:\[(\d+)\]$/.exec(link)?.[1];
    if (inode) fds.add(inode);
  }));
  return linuxOwner(table, fds, pid, port, peer);
}
