import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startCommandJob } from "./command-job.js";
import { buildOsSandboxPolicy, findBwrap, wrapWithOsSandbox } from "./os-sandbox.js";
import { unixSocketBlockProgram } from "./seccomp-unix-block.js";

/**
 * ATO-2469: without network the Linux sandbox also gets a seccomp filter
 * that refuses `socket(AF_UNIX)`, so a socket file the path masks of
 * ATO-1652 do not know about (one in the working folder, a daemon's
 * socket in some other folder) cannot be reached either.
 */

function policy(network: boolean, work = "/home/op/project") {
  return buildOsSandboxPolicy({
    workspaceRoots: [work],
    network,
    home: "/home/op",
    tmp: "/var/tmp-op",
  });
}

function linux(network: boolean, arch = "x64") {
  const w = wrapWithOsSandbox("/bin/sh", ["-c", "ls"], policy(network), {
    platform: "linux",
    bwrap: "/usr/bin/bwrap",
    arch,
  });
  if (!w.ok) throw new Error(w.reason);
  return w;
}

describe("bwrap seccomp without network (ATO-2469)", () => {
  it("passes the AF_UNIX filter on fd 3, before the command", () => {
    const w = linux(false);
    const at = w.args.indexOf("--seccomp");
    expect(at).toBeGreaterThan(-1);
    expect(w.args[at + 1]).toBe("3");
    expect(at).toBeLessThan(w.args.indexOf("--"));
    expect(w.fd3Input?.equals(unixSocketBlockProgram("x64", "LE") as Buffer)).toBe(true);
  });

  it("does the same on an arm64 host", () => {
    const w = linux(false, "arm64");
    expect(w.args).toContain("--seccomp");
    expect(w.fd3Input).toBeDefined();
  });

  it("adds no filter when the network is on", () => {
    const w = linux(true);
    expect(w.args).not.toContain("--seccomp");
    expect(w.fd3Input).toBeUndefined();
  });

  it("falls back to the path masks alone on a host with no program", () => {
    const w = linux(false, "riscv64");
    expect(w.args).not.toContain("--seccomp");
    expect(w.fd3Input).toBeUndefined();
    expect(w.args).toContain("--unshare-net");
  });

  it("never asks Seatbelt for fd 3: macOS denies unix sockets in the profile", () => {
    const w = wrapWithOsSandbox("ls", [], policy(false), { platform: "darwin", seatbeltAvailable: true });
    if (!w.ok) throw new Error(w.reason);
    expect(w.fd3Input).toBeUndefined();
  });
});

describe.skipIf(process.platform === "win32")("startCommandJob fd3Input", () => {
  it("hands the bytes to the child on fd 3 and closes the pipe", async () => {
    const job = startCommandJob("sh", ["-c", "cat <&3"], {
      cwd: process.cwd(),
      fd3Input: Buffer.from("seccomp-bytes"),
    });
    expect(await job.waitFor(10_000)).toBe("exited");
    expect(job.output().stdout).toBe("seccomp-bytes");
    expect(job.exited()?.exitCode).toBe(0);
  });

  it("opens no fd 3 unless asked", async () => {
    const job = startCommandJob("sh", ["-c", "cat <&3 2>/dev/null || echo none"], {
      cwd: process.cwd(),
    });
    expect(await job.waitFor(10_000)).toBe("exited");
    expect(job.output().stdout).toContain("none");
  });
});

/** What a failed real-bwrap run said, for the assertion message. */
function explain(job: ReturnType<typeof startCommandJob>, args: readonly string[]): string {
  const exit = job.exited();
  return [
    `exit ${String(exit?.exitCode)} signal ${String(exit?.signal)}`,
    `stderr: ${job.output().stderr}`,
    `bwrap args: ${args.join(" ")}`,
  ].join("\n");
}

const realBwrap = process.platform === "linux" ? findBwrap() : null;
describe.skipIf(realBwrap === null || unixSocketBlockProgram() === null)(
  "kernel socket policy in a sandboxed command (ATO-2469, real bwrap)",
  () => {
    let dir = "";
    afterEach(() => {
      if (dir !== "") rmSync(dir, { recursive: true, force: true });
    });

    it.skipIf(!existsSync("/usr/bin/python3"))("denies creation of a Unix socket without contacting a peer", async () => {
      dir = mkdtempSync(join(tmpdir(), "atomic-sbx-2469-"));
      const source = [
        "import socket",
        "try: socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)",
        "except PermissionError: print('denied')",
      ].join("\n");
      const w = wrapWithOsSandbox("/usr/bin/python3", ["-I", "-c", source], policy(false, dir), { bwrap: realBwrap });
      if (!w.ok) throw new Error(w.reason);
      const job = startCommandJob(w.command, w.args, { cwd: dir, fd3Input: w.fd3Input });
      expect(await job.waitFor(20_000)).toBe("exited");
      expect(job.output().stdout.trim(), explain(job, w.args)).toBe("denied");
    });

    // Review F1933.1: a datagram pair could `sendto` a named datagram
    // socket (journald's `/dev/log`, one in the working folder).
    it.skipIf(!existsSync("/usr/bin/python3"))("refuses a datagram socketpair, keeps a stream one", async () => {
      dir = mkdtempSync(join(tmpdir(), "atomic-sbx-2469-"));
      const script = [
        "import errno, socket",
        "try:",
        "    socket.socketpair(socket.AF_UNIX, socket.SOCK_DGRAM)",
        "    print('dgram pair made')",
        "except OSError as e:",
        "    print('dgram blocked', errno.errorcode[e.errno])",
        "socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)",
        "print('stream pair ok')",
      ].join("\n");
      const w = wrapWithOsSandbox("/usr/bin/python3", ["-c", script], policy(false, dir), {
        bwrap: realBwrap,
      });
      if (!w.ok) throw new Error(w.reason);
      const job = startCommandJob(w.command, w.args, {
        cwd: dir,
        ...(w.fd3Input === undefined ? {} : { fd3Input: w.fd3Input }),
      });
      expect(await job.waitFor(20_000)).toBe("exited");
      const out = job.output().stdout;
      const why = explain(job, w.args);
      expect(out, why).not.toContain("dgram pair made");
      expect(out, why).toContain("dgram blocked EPERM");
      expect(out, why).toContain("stream pair ok");
    });
  },
);
