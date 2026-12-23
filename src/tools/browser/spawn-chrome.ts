import { ChromeJob, launchChromeJob } from "./windows-chrome-job.js";
import { type ChildProcess, spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import net from "node:net";
import { constants } from "node:fs";
import { access, mkdir } from "node:fs/promises";

/**
 * Spawn a Chromium-family browser with the given args and wait until
 * the DevTools Protocol HTTP endpoint starts responding. Returns both
 * the child process (so the caller can kill it on shutdown) and the
 * resolved CDP base URL (`http://127.0.0.1:<port>`) which Playwright
 * can `connectOverCDP` to.
 *
 * Crucially this does **not** go through Playwright's own launcher;
 * Playwright would otherwise inject `--enable-automation` and a handful
 * of detectable tweaks. Use the private Windows job where supported and
 * the original child process launch elsewhere.
 */

export interface SpawnChromeInput {
  executablePath: string;
  args: readonly string[];
  cdpPort: number;
  userDataDir: string;
  /** Overall budget for "process started + CDP reachable" checks. */
  readinessTimeoutMs: number;
  /** How long between successive readiness probes. */
  pollIntervalMs?: number;
  signal?: AbortSignal;
  /** Publish ownership before the first CDP probe. */
  onSpawned?: (proc: RunningChrome["proc"]) => void;
  onDrained?: (proc: RunningChrome["proc"]) => void;
  /** Keep ownership even when readiness and the subsequent drain both fail. */
  onUncertainJob?: (job: ChromeJob) => void;
}

export interface RunningChrome {
  proc: ChildProcess | ChromeJob;
  cdpUrl: string;
}

// On macOS keep the leader of our private session alive until the browser
// exits. Only the leader signals its *own* group. No lookup of an old PID
// or PGID after exit, even if a renderer has already been reparented.
// The program and its arguments are positional parameters, never shell text.
const macSession = Symbol("private Chromium session");
const macSupervisor = [
  'set +m',
  'group=$(/bin/ps -p "$$" -o pgid=) || exit 125',
  '[ "$group" -eq "$$" ] || exit 125',
  "trap 'kill -KILL 0' USR1",
  "trap 'trap \"\" TERM; kill -TERM 0; wait \"$browser\"; kill -KILL 0' TERM",
  // Only Node holds the other end of fd 3. EOF also covers abrupt host
  // death. Ignore TERM in this watcher so ordinary shutdown stays graceful.
  '(trap "" TERM; read -r line <&3 || kill -KILL 0) &',
  '"$@" 3<&- &',
  'browser=$!',
  'wait "$browser"',
  'kill -KILL 0',
].join("\n");

/**
 * Kill a process and its descendants. On Windows `proc.kill` only signals
 * the direct child, leaving Chrome's helper processes (GPU, renderers)
 * orphaned; `taskkill /T /F` walks the whole tree. Falls back to SIGKILL
 * when the pid is gone or taskkill cannot be spawned.
 */
function killProcessTree(proc: ChildProcess): void {
  if (process.platform === "win32" && typeof proc.pid === "number") {
    try {
      spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      return;
    } catch {
      // fall through to SIGKILL
    }
  }
  try {
    // Ask the live leader to finish its group, including itself.
    proc.kill(macSession in proc ? "SIGUSR1" : "SIGKILL");
  } catch {
    // already dead
  }
}

export async function spawnChrome(
  input: SpawnChromeInput,
): Promise<RunningChrome> {
  const supervise = process.platform === "darwin";
  if (supervise) {
    // A shell launch otherwise masks the original executable's system error.
    if (input.executablePath.includes("/")) {
      try {
        await access(input.executablePath, constants.X_OK);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        throw new Error("failed to spawn Chrome: " + (code === "ENOENT" ? code : "EACCES"));
      }
    }
    input = { ...input, executablePath: "/bin/sh",
      args: ["-c", macSupervisor, "agent-chromium", input.executablePath, ...input.args] };
  }
  await mkdir(input.userDataDir, { recursive: true });

  input.signal?.throwIfAborted();
  const job = process.platform === "win32" ? launchChromeJob(input.executablePath, input.args) : undefined;
  const proc = job ?? spawn(input.executablePath, [...input.args], {
    stdio: supervise ? ["ignore", "pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe"],
    detached: supervise,
  });
  if (supervise) Object.defineProperty(proc, macSession, { value: true });

  // Drain stdio so the kernel pipe buffer never fills up — Chrome prints
  // plenty to stderr (GPU process warnings, font loader chatter) and a
  // full pipe would stall the process after a few seconds.
  if (!(proc instanceof ChromeJob)) {
    proc.stdout?.on("data", () => undefined);
    proc.stderr?.on("data", () => undefined);
  }

  const exitPromise = new Promise<never>((_resolve, reject) => {
    proc.once("exit", (code, signal) => {
      reject(
        new Error(
          `Chrome exited before CDP became ready (code=${code ?? "null"}, signal=${signal ?? "null"})`,
        ),
      );
    });
    proc.once("error", (err) => {
      reject(new Error(`failed to spawn Chrome: ${err.message}`));
    });
  });

  input.onSpawned?.(proc);
  const cdpUrl = `http://127.0.0.1:${input.cdpPort}`;
  try {
    await Promise.race([
      waitForCdpReady({
        cdpUrl,
        signal: input.signal,
        timeoutMs: input.readinessTimeoutMs,
        pollIntervalMs: input.pollIntervalMs ?? 100,
      }),
      exitPromise,
    ]);
  } catch (err) {
    // At final shutdown the backend already owns this drain, even when
    // readiness resolves after the grace period.
    if (input.signal?.aborted && input.onSpawned) throw err;
    if (proc instanceof ChromeJob) {
      try { await proc.stop(3000); }
      catch (error) { input.onUncertainJob?.(proc); throw error; }
    } else killProcessTree(proc);
    input.onDrained?.(proc);
    throw err;
  }

  return { proc, cdpUrl };
}

interface WaitForCdpInput {
  signal?: AbortSignal;
  cdpUrl: string;
  timeoutMs: number;
  pollIntervalMs: number;
}

async function waitForCdpReady(input: WaitForCdpInput): Promise<void> {
  const deadline = Date.now() + input.timeoutMs;
  let lastErr: unknown = null;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`${input.cdpUrl}/json/version`, {
        signal: input.signal
          ? AbortSignal.any([input.signal, AbortSignal.timeout(1_000)])
          : AbortSignal.timeout(1_000),
      });
      if (resp.ok) {
        // Drain body so the socket is released immediately.
        await resp.text().catch(() => "");
        return;
      }
    } catch (err) {
      lastErr = err;
    }
    await sleep(input.pollIntervalMs, undefined, { signal: input.signal });
  }
  const detail = lastErr instanceof Error ? `: ${lastErr.message}` : "";
  throw new Error(
    `CDP endpoint ${input.cdpUrl}/json/version did not become ready within ${input.timeoutMs}ms${detail}`,
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Ask the OS for an unused TCP port bound to loopback. Used when the
 * caller did not pin an explicit `cdpPort`; we still bind through the
 * OS so we do not race with other local services.
 */
export function pickAvailableLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (typeof address !== "object" || address === null) {
        server.close();
        reject(new Error("failed to allocate loopback port"));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

/**
 * Politely ask a spawned Chrome to exit. We first try SIGTERM (which
 * Chrome handles by writing `exit_type=Normal`), then fall back to
 * SIGKILL after a grace period so the caller's shutdown path cannot
 * hang forever.
 */
export async function stopChrome(
  proc: RunningChrome["proc"],
  graceMs = 3_000,
): Promise<void> {
  if (proc instanceof ChromeJob) return proc.stop(graceMs);
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return;
  }
  const exited = new Promise<void>((resolve) => {
    proc.once("exit", () => resolve());
  });
  // Windows has no graceful SIGTERM for Chrome's process tree — go straight
  // to `taskkill /T /F` so no orphaned helper processes linger.
  if (process.platform === "win32") {
    killProcessTree(proc);
    await Promise.race([exited, delay(graceMs)]);
    return;
  }
  try {
    proc.kill("SIGTERM");
  } catch {
    return;
  }
  const timed = await Promise.race([
    exited.then(() => "exited" as const),
    delay(graceMs).then(() => "timeout" as const),
  ]);
  if (timed === "timeout") {
    killProcessTree(proc);
    await exited;
  }
}
