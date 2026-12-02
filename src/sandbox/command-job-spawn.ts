import { spawn, type ChildProcessWithoutNullStreams, type SpawnOptions } from "node:child_process";
import type { Writable } from "node:stream";

/** Feed bwrap's host-generated filter on a private pipe, independently of command stdin. */
export function spawnWithFilter(
  command: string, args: readonly string[], options: SpawnOptions & { fd3Input?: Buffer },
): ChildProcessWithoutNullStreams {
  const { fd3Input, ...spawnOptions } = options;
  if (fd3Input === undefined) return spawn(command, args, spawnOptions) as ChildProcessWithoutNullStreams;
  const stdio = spawnOptions.stdio;
  const streams = Array.isArray(stdio) ? stdio.slice(0, 3) : Array(3).fill(stdio ?? "pipe");
  const child = spawn(command, args, { ...spawnOptions, stdio: [...streams, "pipe"] });
  const pipe = child.stdio[3] as Writable;
  pipe.on("error", () => { /* An early child exit closes its filter pipe. */ });
  pipe.end(fd3Input);
  return child as ChildProcessWithoutNullStreams;
}
