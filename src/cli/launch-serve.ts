/**
 * ATO-2172: the `atag serve` a launched coding CLI talks to.
 *
 * Reuse first: a serve on record (`<stateDir>/serve/<pid>.json`, see
 * serve-reaper.ts) whose process is alive, whose `GET /health` names that
 * same pid, which listens on this machine and works in the same folder.
 * The folder matters because the agent behind `/v1` runs its tools in the
 * serve's working directory, and Claude Code, Codex and OpenCode do not
 * send one.
 *
 * Otherwise a new serve is started in the background on a free loopback
 * port with `--cwd <folder>`. It is NOT started with `--no-parent-exit`:
 * its parent is the `atag launch` process, which lives exactly as long as
 * the CLI, so the serve's orphan guard stops it when the CLI exits. It
 * gets its own process group (`detached`), so a Ctrl+C meant for the CLI
 * does not reach it.
 */

import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, unlinkSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";

import { isSeaBuild, selfInvocation } from "../runtime/self-invocation.js";
import { readServeRecords, type ServeRecord } from "./serve-reaper.js";
import { isAlive } from "./serve-orphan-guard.js";
import { readCoreProcessIdentityAsync, type CoreProcessIdentity } from "../local-llm/core/core-process-identity.js";
import { findPortHolder } from "../local-llm/server/port-holder.js";

export interface LaunchServe {
  readonly baseUrl: string;
  readonly port: number;
  readonly pid: number;
  /** Whether this run started it (and it stops when the CLI exits). */
  readonly started: boolean;
  readonly identity?: CoreProcessIdentity;
}

interface HealthBody {
  readonly runtime?: string;
  readonly pid?: number;
  readonly workingDir?: string;
}

export interface LaunchServeDeps {
  readonly env?: NodeJS.ProcessEnv;
  readonly apiKey?: string;
  readonly fetch?: typeof fetch;
  readonly isAlive?: (pid: number) => boolean;
  readonly readIdentity?: (pid: number) => Promise<CoreProcessIdentity>;
  readonly portOwner?: (port: number) => Promise<number | null>;
  readonly records?: (stateDir: string) => readonly ServeRecord[];
  readonly spawn?: typeof nodeSpawn;
  readonly freePort?: () => Promise<number>;
  readonly sleep?: (ms: number) => Promise<void>;
  /** How long a started serve may take to answer `/health`. */
  readonly readyTimeoutMs?: number;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const PROBE_TIMEOUT_MS = 3_000;
const READY_TIMEOUT_MS = 90_000;
const LAUNCH_LOG_LIMIT = 10;

/** Only launch-owned regular logs are eligible. Never follow a link or remove
 * the log opened for this run, even when a reused port has an old mtime. */
function pruneLaunchLogs(logDir: string, current: string): void {
  try {
    const logs = readdirSync(logDir).filter(name => /^launch-serve-\d+\.log$/.test(name))
      .flatMap(name => {
        try { const path = join(logDir, name); const st = lstatSync(path); return st.isFile() ? [{ path, mtime: st.mtimeMs }] : []; }
        catch { return []; }
      }).sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
    const others = logs.filter(log => log.path !== current);
    for (const log of others.slice(LAUNCH_LOG_LIMIT - 1)) {
      try { unlinkSync(log.path); } catch { /* an open Windows log may still be in use */ }
    }
  } catch { /* retention must not prevent a client from starting */ }
}

export function loopbackBaseUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** Literal loopback only: no DNS, credentials, path, query, fragment or redirect. */
export function isLaunchLoopbackUrl(value: string): boolean {
  if (!/^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname) &&
      !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  } catch { return false; }
}

/** `/health` without the llama probe; null when nothing answered in time. */
export async function readServeHealth(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<HealthBody | null> {
  if (!isLaunchLoopbackUrl(baseUrl)) return null;
  try {
    const res = await fetchImpl(`${baseUrl}/health?llama=0`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      redirect: "error",
    });
    if (!res.ok) return null;
    return (await res.json()) as HealthBody;
  } catch {
    return null;
  }
}

/** A live serve on this machine working in `cwd`, or null. */
export async function findReusableServe(
  stateDir: string,
  cwd: string,
  deps: LaunchServeDeps = {},
): Promise<LaunchServe | null> {
  const alive = deps.isAlive ?? isAlive;
  const records = (deps.records ?? ((dir) => readServeRecords(dir).map((r) => r.record)))(stateDir);
  const folder = resolve(cwd);
  for (const record of records) {
    if (!LOOPBACK_HOSTS.has(record.host) || !alive(record.pid)) continue;
    const baseUrl = loopbackBaseUrl(record.port);
    const identity: CoreProcessIdentity = { pidStartTimeMs: record.pidStartTimeMs,
      ...(record.pidStartId ? { pidStartId: record.pidStartId } : {}) };
    const candidate = { baseUrl, port: record.port, pid: record.pid, started: false, identity };
    if (!await verifyLaunchServe(candidate, deps)) continue;
    const health = await readServeHealth(baseUrl, deps.fetch);
    if (health?.runtime !== "atomic-agent" || health.pid !== record.pid) continue;
    if (typeof health.workingDir !== "string" || resolve(health.workingDir) !== folder) continue;
    return candidate;
  }
  return null;
}

/** OS evidence, not the unauthenticated health response, establishes who receives
 * the owner key. Unknown identity/port ownership requires a fresh server. */
export async function verifyLaunchServe(serve: LaunchServe, deps: LaunchServeDeps = {}): Promise<boolean> {
  const saved = serve.identity;
  if (!saved || typeof saved.pidStartTimeMs !== "number" || !Number.isFinite(saved.pidStartTimeMs) ||
      saved.pidStartTimeMs <= 0 || !Number.isSafeInteger(serve.port) || serve.port < 1 || serve.port > 65535 ||
      !Number.isSafeInteger(serve.pid) || serve.pid < 1 || !(deps.isAlive ?? isAlive)(serve.pid)) return false;
  try {
    const [current, holder] = await Promise.all([
      (deps.readIdentity ?? readCoreProcessIdentityAsync)(serve.pid),
      (deps.portOwner ?? (async port => (await findPortHolder(port))?.pid ?? null))(serve.port),
    ]);
    const same = saved.pidStartId !== undefined && current.pidStartId !== undefined
      ? saved.pidStartId === current.pidStartId
      : current.pidStartTimeMs !== undefined && Math.abs(current.pidStartTimeMs - saved.pidStartTimeMs) <= (process.platform === "linux" ? 1000 : 0);
    return same && holder === serve.pid && (deps.isAlive ?? isAlive)(serve.pid);
  } catch { return false; }
}

/** A port nothing listens on right now, from the OS. */
export function pickFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => (port > 0 ? resolvePort(port) : reject(new Error("no free port"))));
    });
  });
}

/** Start `serve --port <p> --cwd <cwd>` in the background and wait until it answers. */
export async function startLaunchServe(
  stateDir: string,
  cwd: string,
  deps: LaunchServeDeps = {},
): Promise<LaunchServe | { readonly error: string }> {
  // Main's stdin reader reserves POSIX fd 0; it currently fails that check
  // on Windows. Keep the existing explicit server-env ingress there, without
  // changing the key handling owned by W5.2. This env is never the client's.
  const keyOnStdin = !!deps.apiKey && process.platform !== "win32";
  const port = await (deps.freePort ?? pickFreePort)();
  const logDir = join(stateDir, "logs");
  mkdirSync(logDir, { recursive: true });
  const logPath = join(logDir, `launch-serve-${port}.log`);
  const self = selfInvocation({
    execPath: process.execPath,
    argv: process.argv,
    execArgv: process.execArgv,
    isSea: isSeaBuild(),
  });
  const logFd = openSync(logPath, "a");
  pruneLaunchLogs(logDir, logPath);
  let child: ChildProcess;
  try {
    child = (deps.spawn ?? nodeSpawn)(
      self.cmd,
      [
        ...self.args,
        "serve",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--cwd",
        resolve(cwd),
        // Claude Code, Codex and OpenCode never see an approval prompt.
        "--refuse-approvals",
        ...(keyOnStdin ? ["--api-key-stdin"] : []),
      ],
      {
        cwd: resolve(cwd),
        stdio: [keyOnStdin ? "pipe" : "ignore", logFd, logFd],
        detached: true,
        ...(process.platform === "win32" ? { windowsHide: true } : {}),
        env: { ...Object.fromEntries(Object.entries({ ...(deps.env ?? process.env), ATOMIC_AGENT_STATE_DIR: stateDir })
          .filter(([name, value]) => !["ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_TOKEN"].includes(name.toUpperCase()) &&
            (!deps.apiKey || value !== deps.apiKey))),
          ...(!keyOnStdin && deps.apiKey ? { ATOMIC_AGENT_API_KEY: deps.apiKey } : {}),
        },
      },
    );
  } finally {
    closeSync(logFd);
  }
  let exited = false;
  child.on("error", () => { exited = true; });
  child.on("exit", () => { exited = true; });
  child.unref();
  if (keyOnStdin) {
    if (!child.stdin) { child.kill(); return { error: "could not deliver the serve credential through stdin" }; }
    child.stdin.on("error", () => { exited = true; });
    child.stdin.end(`${deps.apiKey}\n`);
  }
  if (child.pid == null) return { error: `could not start atag serve (log: ${logPath})` };

  const baseUrl = loopbackBaseUrl(port);
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = Date.now() + (deps.readyTimeoutMs ?? READY_TIMEOUT_MS);
  while (Date.now() < deadline) {
    if (exited) return { error: `atag serve stopped while starting (log: ${logPath})` };
    const health = await readServeHealth(baseUrl, deps.fetch);
    if (health?.runtime === "atomic-agent" && health.pid === child.pid) {
      return { baseUrl, port, pid: child.pid, started: true };
    }
    await sleep(300);
  }
  try {
    child.kill("SIGTERM");
  } catch {
    // Already gone.
  }
  return { error: `atag serve did not answer on port ${port} in time (log: ${logPath})` };
}

/**
 * Whether serve accepts `token`. A reused serve may run with a key given on
 * its command line, which this process cannot know; better to say so now
 * than to let the CLI fail on its first request.
 */
export async function serveAcceptsKey(
  baseUrl: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!isLaunchLoopbackUrl(baseUrl)) return false;
  try {
    const res = await fetchImpl(`${baseUrl}/api/capabilities`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      redirect: "error",
    });
    return res.ok && (await res.json() as { httpLaunchTokens?: unknown }).httpLaunchTokens === 1;
  } catch {
    return false;
  }
}
