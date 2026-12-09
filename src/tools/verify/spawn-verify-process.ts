/**
 * The child process a `command` or `service` run owns.
 *
 * Spawned `detached` so it leads its own process group, and the whole
 * group is killed with SIGKILL when the run ends — on timeout, on abort,
 * and when the command itself finishes, because a test script that
 * leaves a server behind must not leave it behind in our process tree.
 *
 * `network: false` is a soft block: `HTTP_PROXY` / `HTTPS_PROXY` /
 * `ALL_PROXY` point at an unreachable local port and `NO_PROXY` is
 * emptied, which stops every proxy-honouring client (curl, npm, pip,
 * fetch under undici's env proxy, most SDKs). It is not a sandbox: a
 * raw socket ignores it.
 *
 * The command is model-chosen like an `os.shell.run` one, so it gets the
 * same filtered environment (ATO-347, `buildCommandEnv`): no provider
 * keys, bot tokens or other secret-looking variables. A run's own `env`
 * still wins.
 */
import { linuxProbeClient } from "./linux-service-probe.js";
import { type ChildProcess } from "node:child_process";
import { spawnAttestedCommand } from "../../sandbox/spawn-attested-command.js";

import { canonicalVerifyCwd } from "./verify-canonical-cwd.js";
import { activePolicy } from "../../policy/policy-active.js";
import { policyCallRefusal } from "../../policy/policy-enforce.js";
import { getConfig, getStateSecretPaths, resolveStateDir } from "../../config/index.js";
import { buildCommandEnv, markAgentToolChild } from "../../sandbox/command-env.js";
import {
  buildOsSandboxPolicy,
  formatSandboxUnavailable,
  readOsSandboxSettings,
  wrapWithOsSandbox,
  prepareOsSandboxEnv,
} from "../../sandbox/os-sandbox.js";
import { killProcessTree } from "../../sandbox/kill-process-tree.js";
import {
  buildDirectInvocation,
  buildSubshellInvocation,
} from "../../sandbox/shell-invocation.js";
import { needsShellInterpretation } from "../os/shell/shell.js";

export const OUTPUT_TAIL_CHARS = 8_000;
/** Kept for `stdout contains` checks; past this the head is dropped. */
const OUTPUT_KEEP_CHARS = 1024 * 1024;

export class TailBuffer {
  private text = "";
  private dropped = false;

  append(chunk: Buffer | string): void {
    this.text += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    if (this.text.length > OUTPUT_KEEP_CHARS) {
      this.text = this.text.slice(-OUTPUT_KEEP_CHARS);
      this.dropped = true;
    }
  }

  get truncated(): boolean { return this.dropped; }

  /** Everything kept (up to 1 MiB, head dropped first). */
  all(): string {
    return this.text;
  }

  /** The last 8,000 chars — tail first, that is where the failure is. */
  tail(): string {
    const clipped = this.text.length > OUTPUT_TAIL_CHARS || this.dropped;
    const tail = this.text.slice(-OUTPUT_TAIL_CHARS);
    return clipped ? `…${tail}` : tail;
  }
}

export const NETWORK_BLOCK_PROXY = "http://127.0.0.1:9";

export function networkBlockEnv(): Record<string, string> {
  return {
    HTTP_PROXY: NETWORK_BLOCK_PROXY,
    HTTPS_PROXY: NETWORK_BLOCK_PROXY,
    ALL_PROXY: NETWORK_BLOCK_PROXY,
    http_proxy: NETWORK_BLOCK_PROXY,
    https_proxy: NETWORK_BLOCK_PROXY,
    all_proxy: NETWORK_BLOCK_PROXY,
    NO_PROXY: "",
    no_proxy: "",
  };
}

export interface SpawnVerifyOptions {
  cwd: string;
  serviceProbe?: true;
  workspaceRoot: string;
  env?: Readonly<Record<string, string>>;
  network: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Written to the child's stdin, which is then closed. Absent: stdin is ignored (empty). */
  stdin?: string;
  /** Fixed executors may supply an invocation that never interprets user argv. */
  invocation?: ReturnType<typeof resolveInvocation>;
}

export interface VerifyProcessExit {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly timedOut: boolean;
  readonly aborted: boolean;
  /** `spawn` itself failed (ENOENT and friends). */
  readonly spawnError?: string;
}

export interface VerifyProcess {
  readonly child: ChildProcess;
  readonly probe?: ReturnType<typeof linuxProbeClient>;
  readonly commandLine: string;
  readonly sandboxNotice?: string;
  readonly stdout: TailBuffer;
  readonly stderr: TailBuffer;
  readonly exited: Promise<VerifyProcessExit>;
  /** SIGKILL the whole process group; idempotent. */
  killGroup(): void;
}

/** The argv actually spawned: direct, or through the OS subshell for a command line. */
export function resolveInvocation(
  cmd: string,
  args: readonly string[],
): {
  command: string;
  args: string[];
  commandLine: string;
  windowsVerbatimArguments: boolean;
} {
  const commandLine = [cmd, ...args].join(" ");
  const invocation = needsShellInterpretation(cmd, args)
    ? buildSubshellInvocation(commandLine)
    : buildDirectInvocation(cmd, args);
  return { ...invocation, commandLine };
}

/**
 * `base` with `overrides` on top; an override replaces every spelling of
 * its name (`Path` and `PATH` on Windows), so a pinned PATH is the only one.
 */
function withEnvOverrides(base: NodeJS.ProcessEnv, overrides: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const names = new Set(Object.keys(overrides).map((name) => name.toUpperCase()));
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) if (!names.has(key.toUpperCase())) out[key] = value;
  return { ...out, ...overrides };
}

export function spawnVerifyProcess(
  cmd: string,
  args: readonly string[],
  options: SpawnVerifyOptions,
): VerifyProcess {
  const invocation = options.invocation ?? resolveInvocation(cmd, args);
  for (const command of [{ cmd, args }, { cmd: invocation.command, args: invocation.args }]) {
    const refusal = policyCallRefusal(activePolicy(), "verify.run", { kind: "command", ...command, stdin: options.stdin }, options.cwd);
    if (refusal !== null) throw new Error(refusal);
  }
  const detached = process.platform !== "win32";
  const sandboxed = readOsSandboxSettings().mode === "workspace";
  const cwd = sandboxed ? canonicalVerifyCwd(options.workspaceRoot, options.cwd) : options.cwd;
  const wrapped = sandboxed
    ? wrapWithOsSandbox(invocation.command, invocation.args, buildOsSandboxPolicy({
      workspaceRoots: [options.workspaceRoot],
      stateDir: resolveStateDir(),
      protectedPaths: getStateSecretPaths(getConfig().paths),
      network: false,
    }), { cwd })
    : { ok: true as const, command: invocation.command, args: invocation.args };
  if (!wrapped.ok) throw new Error(formatSandboxUnavailable(wrapped.reason));
  const env = withEnvOverrides({
    ...buildCommandEnv(process.env),
    ...(options.network ? {} : networkBlockEnv()),
  }, options.env ?? {});
  const prepared = sandboxed ? prepareOsSandboxEnv(env, false, cwd) : { env };
  const child = spawnAttestedCommand(wrapped.command, wrapped.args, {
    privateCache: prepared.privateCache,
    fd3Input: wrapped.fd3Input,
    cwd,
    env: markAgentToolChild(prepared.env),
    detached,
    stdio: [options.stdin === undefined && !options.serviceProbe ? "ignore" : "pipe", "pipe", "pipe"],
    windowsHide: true,
    ...(invocation.windowsVerbatimArguments
      ? { windowsVerbatimArguments: true }
      : {}),
  });
  const stdout = new TailBuffer();
  const stderr = new TailBuffer();
  const probe = options.serviceProbe ? linuxProbeClient(child.stdin, child.stdout, chunk => stdout.append(chunk)) : undefined;
  if (!probe) child.stdout?.setEncoding("utf8").on("data", (chunk: string) => stdout.append(chunk));
  child.stderr?.setEncoding("utf8").on("data", (chunk: string) => stderr.append(chunk));
  if (options.stdin !== undefined && child.stdin !== null) {
    // A child that exits without reading closes the pipe (EPIPE): its
    // own exit status is the verdict, not the write.
    child.stdin.on("error", () => {});
    child.stdin.end(options.stdin, "utf8");
  }

  let killed = false;
  let timedOut = false;
  let aborted = false;
  const killGroup = (): void => {
    if (killed) return;
    killed = true;
    if (detached && typeof child.pid === "number") {
      try {
        process.kill(-child.pid, "SIGKILL");
        return;
      } catch {
        // Group already gone, or not a leader after all — fall through.
      }
    }
    killProcessTree(child, { force: true });
  };
  const timer = setTimeout(() => {
    timedOut = true;
    killGroup();
  }, options.timeoutMs);
  const onAbort = (): void => {
    aborted = true;
    killGroup();
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  const exited = new Promise<VerifyProcessExit>((resolve) => {
    let settled = false;
    const finish = (exit: VerifyProcessExit): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      // Whatever the command left running in its group dies with it.
      killGroup();
      resolve(exit);
    };
    child.on("error", (err) => {
      finish({ exitCode: null, signal: null, timedOut, aborted, spawnError: err.message });
    });
    child.on("close", (code, signal) => {
      finish({ exitCode: code, signal, timedOut, aborted });
    });
  });

  return {
    child, commandLine: invocation.commandLine, stdout, stderr, exited, killGroup,
    ...(probe ? { probe } : {}),
    ...(sandboxed && options.network ? { sandboxNotice: "Safe Mode: external network access is disabled for this check." } : {}),
  };
}
