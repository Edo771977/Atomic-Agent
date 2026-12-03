import { catalogSamplingFileIdentity } from "../catalog/gguf-sampling.js";
import { classifyEngineExitReason } from "../server/engine-exit-reason.js";
import { readLogTail } from "../server/log-tail.js";
import { cpuMoeBackendIdentity } from "./core-moe-backend.js";
import { CORE_OPERATION_WAIT_MS, withCoreOperation } from "./core-operation.js";
import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CoreUnavailableError } from "./core-errors.js";
import { setTimeout as delay } from "node:timers/promises";
import { activeCoreVersion, coreLoopbackPort, isSupportedCoreVersion, coreRoot, coreSessionPath, orphanedCoreSession, readCoreBackend, readCoreJson, writeCoreJson, type CoreSession, type CoreSessionRecord } from "./core-state.js";
import { connectCore, ensureCore, withCoreClient } from "./core-client.js";
import { shutdownIdleCoreClient } from "./core-idle.js";
import { noteReleaseTimeout, RELEASE_WAIT_MS, waitForProcessRelease } from "../server/process-release.js";
import { PENDING_EXIT_WAIT_MS, settlePendingExit, settleUnloadedSession, waitForPendingExitOnPort } from "./core-pending-exit.js";
import { withCoreProcessIdentity } from "./core-process-identity.js";
import { readCoreRecordSettled } from "./core-record-read.js";
import { managedListenerAllowsCredentials } from "../server/managed-listener-identity.js";

/**
 * These host arguments are owned by the control contract, never duplicated in extra_args.
 *
 * `speculative.mtp` asks Core for MTP drafting; off unless a caller has
 * checked `coreMtpSwitch` (`core-speculative.ts`), which today is never
 * true for chat: Core clears it on the TurboQuant provider (ATO-452).
 */
export function coreLoadOverrides(args: readonly string[], speculative: { mtp?: boolean } = {}): Record<string, unknown> {
  const skipped = new Set(["-m", "--model", "--host", "--port", "-a", "--alias", "--mmproj"]);
  const extras: string[] = [];
  let ctx = 0;
  let parallel = 1;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (skipped.has(arg)) { i++; continue; }
    if (arg === "--ctx-size") ctx = Number(args[i + 1]);
    if (arg === "--parallel") parallel = Number(args[i + 1]);
    // Core's extra-argument parser understands double-quoted values, not a shell.
    extras.push(`"${arg.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
  }
  extras.push("--slots");
  // Core's own default keeps the vision projector on the CPU
  // (`--no-mmproj-offload`); the llama-server engine offloads it.
  return { ctx_size: ctx, parallel, concurrent_mode: false, auto_unload: false,
    mtp: speculative.mtp === true, dflash: false, offload_mmproj: true, extra_args: extras.join(" ") };
}

/**
 * How long a model load request to Atomic Core may take (Core's own load
 * timeout is 180 s; this adds its connect and reply). The outage wait's
 * live-owner ceiling outlasts it (ATO-1434).
 */
export const CORE_MODEL_LOAD_TIMEOUT_MS = 240_000;

export async function loadCoreSession(dataDir: string, options: {
  role: "chat" | "embedding";
  modelId: string;
  modelPath: string;
  port: number;
  args: readonly string[];
  mmprojPath?: string;
  signal?: AbortSignal;
  /** Bound for an unloaded server still holding `port` (ATO-1748); `PENDING_EXIT_WAIT_MS` by default. */
  pendingExitWaitMs?: number;
  placement?: { identity: string; deadline: number; instanceId?: string; loadOutOfMemory?: boolean };
  /** Windows release wait after cancellation unloads a newly created session. */
  releaseWaitMs?: number;
}): Promise<CoreSession> {
  const deadlineController = new AbortController();
  const remaining = () => {
    options.signal?.throwIfAborted();
    const ms = options.placement ? Math.floor(options.placement.deadline - performance.now()) : CORE_MODEL_LOAD_TIMEOUT_MS;
    if (!Number.isFinite(ms) || ms <= 0) throw new DOMException("Model load deadline reached", "TimeoutError");
    return ms;
  };
  const initialRemaining = remaining();
  const timer = options.placement ? setTimeout(() => deadlineController.abort(new DOMException("Model load deadline reached", "TimeoutError")), initialRemaining) : undefined;
  timer?.unref();
  const preparationSignal = options.placement
    ? options.signal ? AbortSignal.any([options.signal, deadlineController.signal]) : deadlineController.signal
    : options.signal;
  let cleanupFailed = false;
  let cleanupFailure: unknown;
  try {
  return await withCoreOperation(dataDir, async () => {
  remaining();
  const backend = readCoreBackend(dataDir);
  if (!backend) throw new CoreUnavailableError({ stage: "start", reasonCode: "not_installed", detail: "its inference backend is not installed yet" });
  const verifyBackend = () => {
    if (options.placement && (cpuMoeBackendIdentity(dataDir, backend) !== options.placement.identity ||
        cpuMoeBackendIdentity(dataDir) !== options.placement.identity)) throw new Error("Atomic Core backend changed before load");
  };
  verifyBackend();
  // Wait before opening Core: a new Core may reap journaled children on startup.
  await waitForPendingExitOnPort(dataDir, options.port, options.placement ? Math.min(options.pendingExitWaitMs ?? PENDING_EXIT_WAIT_MS, remaining()) : options.pendingExitWaitMs);
  remaining();
  const previous = readCoreJson<CoreSessionRecord>(coreSessionPath(dataDir, options.role));
  if (previous?.awaitingExit && previous.port !== options.port) {
    await waitForPendingExitOnPort(dataDir, previous.port, options.placement ? Math.min(options.pendingExitWaitMs ?? PENDING_EXIT_WAIT_MS, remaining()) : options.pendingExitWaitMs);
  }
  remaining();
  verifyBackend();
  remaining();
  return withCoreClient(dataDir, backend.coreVersion, async client => {
    remaining();
    verifyBackend();
    if (options.placement) {
      if (typeof client.instanceId !== "string" || !client.instanceId) throw new Error("Atomic Core did not identify its instance before load");
      if (options.placement.instanceId !== undefined && options.placement.instanceId !== client.instanceId) throw new Error("Atomic Core instance changed before retry");
      options.placement.instanceId = client.instanceId;
    }
    // An earlier stop left a server that had not exited on this port: a new one
    // beside it would leave our client meeting the old key's server (ATO-1748).
    const path = `/models/${backend.provider}/${encodeURIComponent(options.modelId)}`;
    remaining();
    const before = (await client.snapshot(undefined, preparationSignal)).sessions.find(s => s.provider === backend.provider && s.model_id === options.modelId);
    verifyBackend();
    const cancel = () => { void client.call(`${path}/load/cancel`, {}).catch(() => {}); };
    options.signal?.addEventListener("abort", cancel, { once: true });
    try {
      options.signal?.throwIfAborted();
      const logPath = join(dataDir, options.role === "embedding" ? "llama-embed.log" : "llama-server.log");
      const logStart = options.placement ? (() => {
        try { return statSync(logPath); } catch { return undefined; }
      })() : undefined;
      if (options.placement) options.placement.loadOutOfMemory = false;
      const samplingBinding = { modelId: options.modelId, modelPath: options.modelPath };
      const samplingBefore = options.role === "chat" && !before
        ? catalogSamplingFileIdentity(dataDir, samplingBinding) : undefined;
      const loadRemaining = remaining();
      const result = await client.call<{ session: CoreSession; created: boolean }>(`${path}/load`, {
        modelPath: options.modelPath,
        ...(options.mmprojPath ? { mmprojPath: options.mmprojPath } : {}),
        port: options.port,
        isEmbedding: options.role === "embedding",
        bypassAutoUnload: true,
        timeoutSecs: Math.min(180, Math.ceil(loadRemaining / 1000)),
        logPath,
        overrides: { ...coreLoadOverrides(options.args), version_backend: `${backend.version}/${backend.backend}` },
      }, { timeoutMs: loadRemaining }).catch((error: unknown) => {
        if (options.placement && logStart && error instanceof Error && "code" in error && error.code === "MODEL_LOAD_FAILED") {
          try {
            const end = statSync(logPath);
            const added = end.size - logStart.size;
            if (end.dev === logStart.dev && end.ino === logStart.ino && added > 0) {
              options.placement.loadOutOfMemory = classifyEngineExitReason(readLogTail(logPath, Math.min(added, 65_536)).text) === "out_of_memory";
            }
          } catch { /* an unavailable log supplies no retry evidence */ }
        }
        throw error;
      });
      options.signal?.throwIfAborted();
      const s = result.session;
      if (!Number.isInteger(s.pid) || s.pid <= 0 || s.port !== options.port || s.model_id !== options.modelId || s.model_path !== options.modelPath || s.is_embedding !== (options.role === "embedding") || typeof s.api_key !== "string" || !s.api_key) {
        throw new Error("Atomic Core returned a model session that does not match the requested engine.");
      }
      const record: CoreSessionRecord = await withCoreProcessIdentity({ ...s, provider: backend.provider, coreVersion: backend.coreVersion, instanceId: client.instanceId });
      // Only a new load can learn a file identity. Reuse can preserve an
      // existing witness when the recorded engine and live generation agree.
      const freshSamplingIdentity = result.created === true && samplingBefore &&
        catalogSamplingFileIdentity(dataDir, samplingBinding) === samplingBefore ? samplingBefore : undefined;
      const reusedSamplingIdentity = options.role === "chat" && result.created === false && previous && !previous.awaitingExit &&
        typeof s.generation === "string" && s.generation && s.generation === before?.generation &&
        s.generation === previous.generation && s.pid === before.pid && s.pid === previous.pid &&
        previous.instanceId === record.instanceId && previous.coreVersion === record.coreVersion &&
        previous.provider === record.provider && previous.port === s.port &&
        typeof record.pidStartTimeMs === "number" && previous.pidStartTimeMs === record.pidStartTimeMs &&
        previous.model_id === s.model_id && previous.model_path === s.model_path ? previous.samplingLoadIdentity : undefined;
      record.samplingLoadIdentity = freshSamplingIdentity ?? reusedSamplingIdentity;
      writeCoreJson(coreSessionPath(dataDir, options.role), record);
      return s;
    } catch (err) {
      try {
      // Keep the request alive until Core answers cancellation: aborting only the
      // HTTP socket can leave a load that has already become ready untracked.
      await client.call(`${path}/load/cancel`, {}).catch(() => {});
      if (!before) {
        const live = (await client.snapshot()).sessions.find(s => s.provider === backend.provider && s.model_id === options.modelId && s.model_path === options.modelPath && s.port === options.port);
        if (live) {
          // Persist before cleanup so an unsuccessful unload remains recoverable.
          const record = await withCoreProcessIdentity({ ...live, coreVersion: backend.coreVersion, instanceId: client.instanceId, samplingLoadIdentity: undefined });
          writeCoreJson(coreSessionPath(dataDir, options.role), record);
          const stopped = await client.call<{ success: boolean }>(`${path}/unload`, {}, { timeoutMs: 30_000 });
          if (stopped.success) {
            if (process.platform === "win32") {
              const released = await waitForProcessRelease(live.pid, live.port, { timeoutMs: options.releaseWaitMs ?? RELEASE_WAIT_MS });
              settleUnloadedSession(dataDir, options.role, record, released);
            } else unlinkSync(coreSessionPath(dataDir, options.role));
          }
          else throw new Error("Model startup was interrupted; Core could not stop the model. Retry Stop models.");
        }
      }
      } catch (cleanupError) {
        // A live session may remain. Its cleanup diagnosis takes precedence over
        // the cancellation/deadline that initiated recovery.
        cleanupFailed = true;
        cleanupFailure = cleanupError;
        throw cleanupError;
      }
      throw err;
    } finally { options.signal?.removeEventListener("abort", cancel); }
  }, preparationSignal, { retireSessions: true });
  }, { ...(options.placement ? { waitMs: Math.min(CORE_OPERATION_WAIT_MS, initialRemaining) } : {}), ...(preparationSignal ? { signal: preparationSignal } : {}) });
  } catch (err) {
    if (cleanupFailed) throw cleanupFailure;
    // Node's cancellable lock polling wraps the reason in an AbortError.
    options.signal?.throwIfAborted();
    if (deadlineController.signal.aborted) throw deadlineController.signal.reason;
    throw err;
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

/**
 * Return true even for a stale record: falling through to kill(pid) would bypass Core ownership.
 * `waitMs` bounds the wait for the engine lock; `releaseWaitMs` the Windows wait for the unloaded server to exit.
 */
export async function stopCoreSession(dataDir: string, role: "chat" | "embedding", opts: { waitMs?: number; releaseWaitMs?: number; resize?: { deadline: number; instanceId?: string; pid: number; signal?: AbortSignal } } = {}): Promise<boolean> {
  const resize = opts.resize;
  resize?.signal?.throwIfAborted();
  const budget = resize ? Math.max(0, Math.ceil(resize.deadline - performance.now())) : undefined;
  if (budget === 0) return false;
  // Every llama-server stop asks here first. A user who never ran Core has no
  // core folder, and must not contend for its lock. Otherwise skip the lock only
  // when there is no record and no engine operation: a Core load in another
  // process writes its record at the end, so Stop must wait on its lock.
  const root = coreRoot(dataDir);
  if (!existsSync(root) || (!existsSync(coreSessionPath(dataDir, role)) &&
      !existsSync(join(root, "operation.lock")) && !existsSync(join(root, "operation-gate.lock")))) {
    if (resize) throw new Error("Cannot verify the Core session before context resizing.");
    return false;
  }
  const deadlineSignal = budget === undefined ? undefined : AbortSignal.timeout(budget);
  const signal = resize?.signal && deadlineSignal ? AbortSignal.any([resize.signal, deadlineSignal]) : deadlineSignal;
  const expired = () => {
    // Caller cancellation is an explicit refusal; an exhausted optional resize
    // budget merely leaves the already-ready model in service.
    resize?.signal?.throwIfAborted();
    return deadlineSignal?.aborted || (resize !== undefined && performance.now() >= resize.deadline);
  };
  let unloadSent = false;
  try {
  return await withCoreOperation(dataDir, async () => {
  const path = coreSessionPath(dataDir, role);
  const record = readCoreJson<CoreSessionRecord>(path);
  if (resize && (!record || record.awaitingExit || record.instanceId !== resize.instanceId || record.pid !== resize.pid))
    throw new Error("The Core session changed before context resizing.");
  if (!record || expired()) return false;
  // Unloaded by an earlier stop whose release wait ran out (ATO-1748): Core
  // no longer has it, up or down. Wait for it again; the record stays while it
  // holds on. Never the crashed-Core reap below: there is nothing to reap.
  if (record.awaitingExit) {
    await settlePendingExit(dataDir, role, record, opts.releaseWaitMs ?? RELEASE_WAIT_MS);
    return true;
  }
  const client = await connectCore(dataDir, record.coreVersion, signal);
  if (expired()) return false;
  if (resize && !client) throw new Error("Cannot verify the Core session before context resizing.");
  if (!client) {
    let alive = true;
    try { process.kill(record.pid, 0); } catch (err) { alive = (err as NodeJS.ErrnoException).code !== "ESRCH"; }
    // Core crashed and left its model running: a new Core reaps it.
    if (alive) { await reapThroughNewCore(dataDir, role, record); return true; }
  }
  if (client) {
    const snapshot = await client.snapshot(undefined, signal);
    if (expired()) return false;
    if (resize && snapshot.instance_id !== record.instanceId)
      throw new Error("The Core instance changed before context resizing.");
    const session = snapshot.sessions.find(s => s.provider === record.provider && s.model_id === record.model_id);
    if (resize && !session) throw new Error("Cannot verify the Core session before context resizing.");
    if (session) {
      if (snapshot.instance_id !== record.instanceId || session.pid !== record.pid ||
          session.generation !== record.generation || session.model_path !== record.model_path) {
        throw new Error("The Core session changed. Refresh engine status before stopping it.");
      }
      const identified = await withCoreProcessIdentity(record);
      if (expired()) return false;
      unloadSent = true;
      const result = await client.call<{ success: boolean; error?: string }>(`/models/${record.provider}/${encodeURIComponent(record.model_id)}/unload`, {}, { timeoutMs: 30_000 });
      if (!result.success) throw new Error(result.error ?? "Atomic Core could not stop the model.");
      // On Windows the unload can answer before Core's llama-server has exited and
      // freed its port; the next load on that port then failed to bind (ATO-304).
      // Waited under the engine lock, so a start queued behind this stop waits too.
      if (process.platform === "win32") {
        const released = await waitForProcessRelease(record.pid, record.port, { timeoutMs: opts.releaseWaitMs ?? RELEASE_WAIT_MS });
        noteReleaseTimeout(join(dataDir, role === "embedding" ? "llama-embed.log" : "llama-server.log"), record.pid, record.port, released);
        // A server that has not exited still answers on its port with the old
        // key; keep its record (marked) so the next load there waits (ATO-1748).
        settleUnloadedSession(dataDir, role, identified, released);
        return true;
      }
    }
  }
  const pidPath = join(dataDir, role === "chat" ? "llama-server.pid" : "llama-embed.pid");
  try { if (readFileSync(pidPath, "utf8").trim() === String(record.pid)) unlinkSync(pidPath); } catch { /* no legacy mirror */ }
  unlinkSync(path);
  return true;
  }, { ...(opts.waitMs === undefined ? {} : { waitMs: opts.waitMs }), ...(signal ? { signal } : {}) });
  } catch (error) {
    if (!unloadSent && expired()) return false;
    throw error;
  }
}

const ORPHAN_EXIT_WAIT_MS = 6_000;

async function waitForExit(pid: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  for (;;) {
    try { process.kill(pid, 0); } catch (err) { if ((err as NodeJS.ErrnoException).code === "ESRCH") return true; }
    if (Date.now() >= deadline) return false;
    await delay(100);
  }
}

/**
 * Core died while its model server lives on. Starting Core again for that
 * version makes the new owner reap the children its process journal names
 * (Core's own identity check, never a signal from here); then the record is
 * dropped. Throws a plain sentence when Core cannot be started or would not
 * reap the process. The caller holds the engine operation lock.
 */
async function reapThroughNewCore(dataDir: string, role: "chat" | "embedding", record: CoreSessionRecord): Promise<void> {
  const stuck = `Atomic Core stopped unexpectedly while its model server (pid ${record.pid}) kept running`;
  try { await ensureCore(dataDir, record.coreVersion); }
  catch (err) { throw new Error(`${stuck}, and Core could not be restarted to stop it: ${err instanceof Error ? err.message : String(err)}`, { cause: err }); }
  if (!(await waitForExit(record.pid, ORPHAN_EXIT_WAIT_MS))) {
    throw new Error(`${stuck}, and the restarted Core could not confirm it as its own. Quit that process, then retry.`);
  }
  const pidPath = join(dataDir, role === "chat" ? "llama-server.pid" : "llama-embed.pid");
  try { if (readFileSync(pidPath, "utf8").trim() === String(record.pid)) unlinkSync(pidPath); } catch { /* no legacy mirror */ }
  try { unlinkSync(coreSessionPath(dataDir, role)); } catch { /* already gone */ }
}

/**
 * Recover from a crashed Core before a start: when a session's Core is gone
 * but its model server still runs (`orphanedCoreSession`), restart Core so
 * it reaps the orphan, and forget the record. Returns whether anything was
 * recovered; throws a plain sentence when it could not be.
 */
export async function recoverOrphanedCoreSessions(dataDir: string): Promise<boolean> {
  if (!existsSync(coreRoot(dataDir))) return false;
  if (!orphanedCoreSession(dataDir, "chat") && !orphanedCoreSession(dataDir, "embedding")) return false;
  return withCoreOperation(dataDir, async () => {
    let recovered = false;
    for (const role of ["chat", "embedding"] as const) {
      const record = orphanedCoreSession(dataDir, role);
      if (!record) continue;
      await reapThroughNewCore(dataDir, role, record);
      recovered = true;
    }
    return recovered;
  });
}

export async function coreSessionStatus(dataDir: string, role: "chat" | "embedding", signal?: AbortSignal): Promise<CoreSession | null> {
  signal?.throwIfAborted();
  const record = readCoreJson<CoreSessionRecord>(coreSessionPath(dataDir, role));
  if (!record || record.awaitingExit) return null;
  /* ATO-920: a record from a Core this build does not know (a newer
     desktop wrote it into the shared folder) is not a session this build
     can ask about, the same as `readCoreSession` treats it. Connecting
     would throw "not supported by this Agent build" out of a status poll,
     which on Windows surfaced as an unhandled rejection. */
  if (!isSupportedCoreVersion(record.coreVersion)) return null;
  const client = await (signal ? connectCore(dataDir, record.coreVersion, signal) : connectCore(dataDir, record.coreVersion));
  if (!client) return null;
  const snapshot = await (signal ? client.snapshot(undefined, signal) : client.snapshot());
  const session = snapshot.sessions.find(s => s.provider === record.provider && s.model_id === record.model_id && s.port === record.port && s.model_path === record.model_path);
  if (!session) return null;
  if (session.pid !== record.pid || session.generation !== record.generation || client.instanceId !== record.instanceId ||
      session.api_key !== record.api_key) {
    // A status poll must not contend with a long install/load. Only a changed
    // owner needs a short, guarded refresh; the next poll can retry it.
    await withCoreOperation(dataDir, async () => {
      const current = readCoreJson<CoreSessionRecord>(coreSessionPath(dataDir, role));
      if (current?.instanceId !== record.instanceId || current?.generation !== record.generation) return;
      const identified = await withCoreProcessIdentity({ ...session, coreVersion: client.version, instanceId: client.instanceId, samplingLoadIdentity: undefined });
      signal?.throwIfAborted();
      writeCoreJson(coreSessionPath(dataDir, role), identified);
      writeFileSync(join(dataDir, role === "chat" ? "llama-server.pid" : "llama-embed.pid"), String(session.pid), { mode: 0o600 });
    }, { waitMs: 0 }).catch(() => {});
  }
  signal?.throwIfAborted();
  return session;
}

/**
 * A Core model server answered 401: the key in `core/<role>.json` is not
 * the one its session runs with now (Core restarted the session, or the
 * record went stale). Ask the running Core once for the session recorded
 * on that port and return its current key; `coreSessionStatus` refreshes
 * the record on the way. Only a loopback URL on a recorded Core port
 * qualifies (`coreLoopbackPort`), so the key never follows a configured
 * URL to another host. Never starts Core. `null` when nothing better is
 * known: no Core session on that port, Core down, or the session gone.
 */
export async function refreshCoreKeyForUrl(dataDir: string, url: string, status: typeof coreSessionStatus = coreSessionStatus, signal?: AbortSignal): Promise<string | null> {
  signal?.throwIfAborted();
  const port = coreLoopbackPort(url);
  if (port === null) return null;
  for (const role of ["chat", "embedding"] as const) {
    // A record that is there but did not read is read again (ATO-2460).
    const record = await readCoreRecordSettled(coreSessionPath(dataDir, role), undefined, signal);
    if (!record || record.awaitingExit || String(record.port) !== port) continue;
    try {
      if (!(await managedListenerAllowsCredentials(dataDir, record.port, signal, record))) return null;
      const session = await (signal ? status(dataDir, role, signal) : status(dataDir, role));
      if (!session) return null;
      // Status may refresh under its own operation lock. Never nest that call.
      return await withCoreOperation(dataDir, async () => {
        signal?.throwIfAborted();
        const current = readCoreJson<CoreSessionRecord>(coreSessionPath(dataDir, role));
        if (!current || current.awaitingExit || current.pid !== session.pid || current.port !== session.port ||
            current.generation !== session.generation || current.model_id !== session.model_id ||
            current.model_path !== session.model_path || current.provider !== session.provider || current.api_key !== session.api_key ||
            !(await managedListenerAllowsCredentials(dataDir, current.port, signal, current))) return null;
        return typeof current.api_key === "string" && current.api_key ? current.api_key : null;
      }, { waitMs: 0 });
    } catch { signal?.throwIfAborted(); return null; }
  }
  return null;
}

/**
 * Stop the CLI-scoped Core daemon when it serves nothing, for the last
 * agent session's stopOnExit teardown. Returns false, leaving Core running,
 * when it is not running, still has a model session (a warm `models start`
 * model), or another client is attached: Core's own `/shutdown` checks the
 * other leases and closes admission in one step, so this never stops a Core
 * someone else is using. Never force, never signal a PID.
 */
export async function stopIdleCore(dataDir: string): Promise<boolean> {
  if (!existsSync(coreRoot(dataDir))) return false;
  return withCoreOperation(dataDir, async () => {
    const client = await connectCore(dataDir, activeCoreVersion(dataDir));
    if (!client) return false;
    return shutdownIdleCoreClient(client);
  }, { waitMs: 2_000 });
}

/**
 * `stopIdleCore` for quit and stop paths: bounded to a few seconds, never
 * throws, never signals a PID. False when Core was left running (busy,
 * unreachable, slow to answer).
 */
export async function retireIdleCore(dataDir: string, timeoutMs = 5_000): Promise<boolean> {
  const timer = new AbortController();
  try {
    return await Promise.race([
      stopIdleCore(dataDir).catch(() => false),
      delay(timeoutMs, false, { signal: timer.signal }).catch(() => false),
    ]);
  } finally { timer.abort(); }
}
