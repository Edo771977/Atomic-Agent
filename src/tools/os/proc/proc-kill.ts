import { win32 } from "node:path";
import { windowsProcess } from "../../../native/windows-process.js";
import { windowsSystemExecutable } from "../../../sandbox/windows-system-executable.js";
import { compressToolResult } from "../../../compressor/result-compressor.js";
import type { ToolDefinition } from "../../tool-registry.js";
import { runCommand } from "../../../sandbox/command-runner.js";
import {
  requireApproval,
  type DangerousToolOptions,
} from "../../../approval/dangerous-tool.js";

export type KillSignal = "SIGTERM" | "SIGKILL" | "SIGINT" | "SIGHUP";

const SUPPORTED_SIGNALS: readonly KillSignal[] = [
  "SIGTERM",
  "SIGKILL",
  "SIGINT",
  "SIGHUP",
];

interface KillArgs {
  pid: number;
  signal: KillSignal;
}

/**
 * Dangerous tool. Always requires approval; preview includes a snapshot
 * of the target process (name + user) so the operator can sanity-check
 * that the PID points at what they expect before the signal flies.
 */
export function buildOsProcKillTool(
  options: DangerousToolOptions,
): ToolDefinition {
  return {
    name: "os.proc.kill",
    description:
      "Send a signal to a process by PID. Dangerous — always requires approval. Args: `pid` (required), `signal` (SIGTERM|SIGKILL|SIGINT|SIGHUP, default SIGTERM).",
    readonly: false,
    async run(rawArgs, ctx) {
      const args = parseArgs(rawArgs);
      ctx.signal.throwIfAborted();
      const target = await describeTarget(args.pid, ctx.signal);
      ctx.signal.throwIfAborted();
      const preview = target.kind === "verified" ? `target: ${target.line}`
        : target.kind === "absent" ? `target pid ${args.pid} not found`
        : `WARNING: identity NOT VERIFIED for pid ${args.pid} (${target.reason}). Approving signals whoever holds this PID.`;
      await requireApproval(
        options,
        {
          sessionId: ctx.sessionId,
          tool: "os.proc.kill",
          category: "proc_kill",
          reason: `send ${args.signal} to pid ${args.pid}`,
          preview,
          affectedResources: [`pid:${args.pid}`],
        },
        ctx.signal,
      );

      const sent = await signalApprovedTarget(args, target, ctx.signal);
      return compressToolResult({
        tool: "os.proc.kill",
        status: sent.ok ? "ok" : "error",
        output: sent.ok
          ? `sent ${args.signal} to pid ${args.pid}`
          : sent.unknown ? sent.error
          : `failed to send ${args.signal} to pid ${args.pid}: ${sent.error}`,
        details: {
          pid: args.pid,
          signal: args.signal,
          success: !sent.ok && sent.unknown ? null : sent.ok,
          error: sent.error ?? null,
          preview,
        },
      });
    },
  };
}

function parseArgs(raw: Record<string, unknown>): KillArgs {
  if (
    typeof raw.pid !== "number" ||
    !Number.isSafeInteger(raw.pid) ||
    raw.pid <= 0 || raw.pid > (process.platform === "win32" ? 0xffffffff : 0x7fffffff)
  ) {
    throw new Error("os.proc.kill: `pid` must be a positive integer");
  }
  const pid = raw.pid;
  let signal: KillSignal = "SIGTERM";
  if (raw.signal !== undefined && raw.signal !== null) {
    if (typeof raw.signal !== "string") {
      throw new Error("os.proc.kill: `signal` must be a string");
    }
    const upper = raw.signal.toUpperCase();
    if (!(SUPPORTED_SIGNALS as readonly string[]).includes(upper)) {
      throw new Error(
        `os.proc.kill: unsupported signal ${JSON.stringify(raw.signal)} (supported: ${SUPPORTED_SIGNALS.join(", ")})`,
      );
    }
    signal = upper as KillSignal;
  }
  return { pid, signal };
}

type Target =
  | { kind: "verified"; line: string; identity: string }
  | { kind: "absent" }
  | { kind: "unknown"; reason: string };

const unknownTarget = (reason: string): Target => ({ kind: "unknown", reason });

async function describeTarget(pid: number, signal: AbortSignal): Promise<Target> {
  const windows = process.platform === "win32";
  const opts = { cwd: process.cwd(), signal, timeoutMs: 5_000 };
  try {
    const res = windows
      ? await runCommand(win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tasklist.exe"),
          ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], opts)
      : await runCommand("ps", ["-o", "pid=,lstart=,user=,comm=", "-p", String(pid)], opts);
    signal.throwIfAborted();
    if (res.timedOut) return unknownTarget("check timed out after 5 seconds");
    if (res.truncated || res.stderr.trim()) return unknownTarget("incomplete check");
    const line = res.stdout.trim();
    if (!windows && res.exitCode === 1 && !line) return { kind: "absent" };
    if (res.exitCode !== 0 || !line || /[\r\n]/.test(line)) return unknownTarget("check failed");
    if (!windows) {
      // lstart includes the year and seconds. Use owner and command as well.
      const fields = /^(\d+)\s+(?:\S+\s+){3}\d\d:\d\d:\d\d\s+\d{4}\s+\S+\s+.+$/.exec(line);
      return fields && Number(fields[1]) === pid
        ? { kind: "verified", line, identity: line }
        : unknownTarget("unexpected process row");
    }

    // /NH /FO CSV returns five quoted fields or a localized notice.
    // A malformed row is never evidence of absence.
    const fields = /^"([^"]+)","(\d+)","[^"]*","\d+","[^"]*"$/.exec(line);
    if (!fields && /^[^":\r\n]+:\s+[^"\r\n]+$/.test(line)) {
      try { process.kill(pid, 0); } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") return { kind: "absent" };
      }
    }
    if (!fields || Number(fields[2]) !== pid) return unknownTarget("unexpected process row");
    const instance = windowsProcess(pid);
    if (!instance || win32.basename(instance.pidExecutable).toLowerCase() !== fields[1]!.toLowerCase()) {
      return unknownTarget("could not confirm image and start time");
    }
    // Never put the full executable path in a preview or a receipt.
    return { kind: "verified", line, identity: `${instance.pidStartTimeMs}:${instance.pidExecutable}` };
  } catch {
    signal.throwIfAborted();
    return unknownTarget("check failed");
  }
}

type SendResult = { ok: true; error: null } | { ok: false; error: string; unknown?: boolean };

async function signalApprovedTarget(args: KillArgs, target: Target, signal: AbortSignal): Promise<SendResult> {
  signal.throwIfAborted();
  if (target.kind === "absent") return { ok: false, error: "process not found at approval" };
  if (target.kind === "verified") {
    const current = await describeTarget(args.pid, signal);
    signal.throwIfAborted();
    if (current.kind === "absent") return { ok: false, error: "process no longer exists" };
    if (current.kind === "unknown") {
      return { ok: false, error: `could not verify identity (${current.reason}). Check the PID and retry.` };
    }
    if (current.identity !== target.identity) return { ok: false, error: "process identity changed since approval" };
  }
  return sendSignal(args.pid, args.signal);
}

async function sendSignal(
  pid: number,
  signal: KillSignal,
): Promise<SendResult> {
  // Windows `process.kill` cannot deliver POSIX signals to arbitrary
  // processes (SIGHUP throws EINVAL). Map onto `taskkill`: SIGKILL forces
  // termination (`/F`), the softer signals request a graceful close.
  if (process.platform === "win32") {
    const force = signal === "SIGKILL";
    const taskkillArgs = force
      ? ["/PID", String(pid), "/F"]
      : ["/PID", String(pid)];
    try {
      const res = await runCommand(windowsSystemExecutable("taskkill.exe"), taskkillArgs, {
        cwd: process.cwd(),
        timeoutMs: 5_000,
      });
      if (res.timedOut) {
        return { ok: false, unknown: true, error: "taskkill timed out. Outcome unknown. Check the process list before retrying." };
      }
      if (res.exitCode === 0) return { ok: true, error: null };
      return {
        ok: false,
        error: `taskkill exited with ${res.exitCode}`,
      };
    } catch {
      return { ok: false, error: "could not run taskkill" };
    }
  }
  try {
    process.kill(pid, signal);
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
