import type { ChildProcess } from "node:child_process";
import { stopOwnedEngineChild } from "./engine-owned-stop.js";
import { engineStopWarning } from "./engine-stop-warning.js";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";

import {
  resolveEmbeddingPidFilePath,
  resolveServerBinPath,
  resolveVersionFilePath,
  resolveLaunchFilePath,
  resolvePidFilePath,
} from "../backend-paths.js";
import { fetchServedModelIds } from "./daemon-launch-guard.js";
import { isPortOpen } from "./process-release.js";
import { readCoreSession } from "../core/core-state.js";
import { withCoreOperation } from "../core/core-operation.js";
import { recoverOrphanedCoreSessions, stopCoreSession } from "../core/core-sessions.js";
import { atagDataDirOf, isStateDirInUse, type PortHolder } from "./port-holder.js";
import { engineStopIdentity, readRecordedEnginePid, findRegisteredEnginePortHolder, recordedEngineHolderIdentity, ownedEngineChild, judgeEnginePid, isEngineImage, readEngineIdentity, writeRecordedEnginePid, type RecordedEnginePid, type EnginePidDeps } from "./engine-pid-identity.js";
import { hasOtherLiveSessions } from "./session-registry.js";

/**
 * Clear a managed port before a launch, so a start never meets a
 * `PortTakenError` it could have resolved itself. The rules, in order:
 *
 *   - our own data dir's llama-server serving the alias we want →
 *     **adopt** it (write its pid; the model is already warm), unless the
 *     chat launch wants another LoRA adapter than the one it was launched
 *     with (ATO-1106), which **stops** it like another model would;
 *   - our own data dir's llama-server serving anything else → **stop** it:
 *     the config it was launched for is gone, and every session of this
 *     data dir reads the same config;
 *   - another atomic-agent data dir's llama-server that nothing of that
 *     state dir is using (no live session marker, `sessions.sqlite` open
 *     by no process) → **stop** it: it outlived the run that started it;
 *   - a live Atomic Core session of our data dir on the port (Core owns it)
 *     → **adopt** it when it is the same role serving the alias we want,
 *     otherwise unload it **through Core**; never signalled, never moved;
 *   - Atomic Core's llama-server of our data dir with no live session (a
 *     crashed Core left it) → restart Core, which reaps it;
 *   - anything else — another state dir still in use, Atomic Chat,
 *     Ollama, a server the operator runs by hand, a holder we cannot
 *     identify → never touched; **move** to the next free port.
 *
 * `move: false` (`models start`, ATO-2458) keeps every rule above but the
 * move: where it would move, the port is left as it is (`held`) and the
 * launch meets the holder's `PortTakenError`. A move is saved to config,
 * which a host that caches its config (the desktop's agent) would not see.
 *
 * Parentless is not abandoned: a managed llama-server is spawned
 * detached on purpose, so a `ppid` of 1 is what a healthy daemon looks
 * like and is never read as evidence here.
 */

export type ReclaimOutcome =
  | { kind: "free" }
  | { kind: "adopted"; pid: number }
  | { kind: "stopped"; pid: number; why: string }
  | { kind: "moved"; port: number; why: string }
  /** `move: false` only: the holder stays, the port is not moved. */
  | { kind: "held"; why: string };

export interface ReclaimRequest {
  signal?: AbortSignal;
  port: number;
  role: "chat" | "embedding";
  /** `config.paths.localModelsDataDir` of this process. */
  ownDataDir: string;
  /** The `-a` alias the launch would use (the catalog model id). */
  alias: string;
  /** Ports a move must not land on (the other daemon's). */
  avoidPorts: readonly number[];
  /**
   * `loraAdapterKey` of the adapter the launch would use (`null`: none).
   * Omitted: the adapter is not compared, as for the embedding daemon.
   */
  loraAdapter?: string | null;
  /** `false`: never move the port; a foreign holder keeps it (`held`). Default `true`. */
  move?: boolean;
}

export interface ReclaimDeps {
  findHolder: (port: number) => Promise<PortHolder | null>;
  servedModels: (port: number) => Promise<string[] | null>;
  stateDirInUse: (atagDataDir: string) => Promise<boolean>;
  liveSessions: (atagDataDir: string) => boolean;
  stopProcess: (pid: number, identity?: EnginePidDeps) => Promise<void>;
  verifyHolder?: (holder: PortHolder, req?: ReclaimRequest) => Promise<EnginePidDeps | null>;
  legacyIdentity?: (req: ReclaimRequest, holder: PortHolder) => Promise<RecordedEnginePid | null>;
  healthy?: (port: number) => Promise<boolean>;
  registerIdentity?: (req: ReclaimRequest, record: RecordedEnginePid) => void;
  portOpen: (port: number) => Promise<boolean>;
  writePidFile: (dataDir: string, role: ReclaimRequest["role"], pid: number) => void;
  samePath: (a: string, b: string) => boolean;
  /** The live Atomic Core session of `dataDir` listening on `port`, if any. */
  coreSessionOnPort?: (dataDir: string, port: number) => CoreSessionOnPort | null;
  /** Revalidate OS ownership and write an adoption mirror under the engine lock. */
  validateCoreSession?: (req: ReclaimRequest, session: CoreSessionOnPort, adopt: boolean) => Promise<boolean>;
  /** Unload one role's Core session through Core. */
  stopCoreRole?: (dataDir: string, role: ReclaimRequest["role"]) => Promise<boolean>;
  /** Restart a crashed Core so it reaps the model it left running. */
  recoverCore?: (dataDir: string) => Promise<boolean>;
  /** The LoRA adapter key the live server `pid` of `dataDir` was launched with. */
  launchedLoraAdapter?: (dataDir: string, pid: number) => string | null;
  waitMs?: number;
}

export interface CoreSessionOnPort {
  role: ReclaimRequest["role"];
  pid: number;
  modelId: string;
}

export async function reclaimManagedPort(
  req: ReclaimRequest,
  deps: ReclaimDeps = defaultReclaimDeps(),
): Promise<ReclaimOutcome> {
  req.signal?.throwIfAborted();
  if (!(await deps.portOpen(req.port))) return { kind: "free" };

  // Atomic Core's own session: adopted or unloaded through Core, never
  // treated as a foreign holder (which would move the port and save it).
  const core = deps.coreSessionOnPort?.(req.ownDataDir, req.port) ?? null;
  if (core) {
    const holder = await deps.findHolder(req.port);
    if (holder?.pid !== core.pid || !holder.coreManaged || !holder.atagDataDir ||
        !deps.samePath(holder.atagDataDir, req.ownDataDir)) {
      return move(req, deps, "the Core record does not identify this port's managed holder");
    }
    const sameModel = core.role === req.role && core.modelId === req.alias;
    const sameAdapter = sameLoraAdapter(req, deps, core.pid);
    const healthy = !deps.healthy || await deps.healthy(req.port);
    const adopt = sameModel && sameAdapter && healthy;
    req.signal?.throwIfAborted();
    if (deps.validateCoreSession && !(await deps.validateCoreSession(req, core, adopt))) {
      return move(req, deps, "the Core port holder's current start identity could not be verified");
    }
    req.signal?.throwIfAborted();
    if (adopt) {
      if (!deps.validateCoreSession) deps.writePidFile(req.ownDataDir, req.role, core.pid);
      return { kind: "adopted", pid: core.pid };
    }
    const why = sameModel && sameAdapter
      ? `unloaded Atomic Core's ${core.role} model ${core.modelId} (pid ${core.pid}) through Core: its health check did not pass`
      : sameModel
      ? `unloaded Atomic Core's ${core.role} model ${core.modelId} (pid ${core.pid}) through Core: launched with another LoRA adapter`
      : `unloaded Atomic Core's ${core.role} model ${core.modelId} (pid ${core.pid}) through Core: not ${req.alias}`;
    await deps.stopCoreRole?.(req.ownDataDir, core.role);
    if (await waitClosed(req.port, deps)) return { kind: "stopped", pid: core.pid, why };
    return move(req, deps, `${why}, but it did not release the port`);
  }

  const holder = await deps.findHolder(req.port);
  const verdict = await judgeHolder(req, holder, deps);
  req.signal?.throwIfAborted();
  if (verdict.kind === "adopt") {
    if (verdict.owned) {
      const latest = await deps.findHolder(req.port);
      if (latest?.pid !== verdict.pid || ownedEngineChild(ownPidPath(req), verdict.pid) !== verdict.owned) {
        return move(req, deps, "owned port holder changed before adoption");
      }
    }
    if (verdict.legacy) {
      const latest = await deps.findHolder(req.port);
      if (!latest || latest.pid !== verdict.pid || !(await judgeEnginePid(verdict.pid, { record: verdict.legacy })).signal) {
        return move(req, deps, manualStop(req.port, verdict.pid, "legacy port identity changed before adoption", false, latest?.pid === verdict.pid));
      }
      req.signal?.throwIfAborted();
      try { deps.registerIdentity!(req, verdict.legacy); }
      catch { return move(req, deps, manualStop(req.port, verdict.pid, "legacy identity could not be recorded")); }
    }
    req.signal?.throwIfAborted();
    deps.writePidFile(req.ownDataDir, req.role, verdict.pid);
    return { kind: "adopted", pid: verdict.pid };
  }
  if (verdict.kind === "stop-owned") {
    const latest = await deps.findHolder(req.port);
    if (latest?.pid !== verdict.pid || ownedEngineChild(ownPidPath(req), verdict.pid) !== verdict.child) {
      return move(req, deps, "owned port holder changed before stop");
    }
    req.signal?.throwIfAborted();
    await stopOwnedEngineChild(verdict.child, ownPidPath(req), req.port, deps.waitMs ?? 5000);
    if ((verdict.child.exitCode !== null || verdict.child.signalCode !== null) && await waitClosed(req.port, deps)) {
      return { kind: "stopped", pid: verdict.pid, why: "stopped our live managed child through its spawn handle before a fresh launch" };
    }
    return move(req, deps, `our managed child pid ${verdict.pid} did not exit or release port ${req.port}`);
  }
  if (verdict.kind === "recover") {
    req.signal?.throwIfAborted();
    const recovered = await deps.recoverCore?.(req.ownDataDir).catch(() => false);
    if (recovered && (await waitClosed(req.port, deps))) {
      return { kind: "stopped", pid: verdict.pid, why: verdict.why };
    }
    return move(req, deps, `port ${req.port} is held by Atomic Core's llama-server pid ${verdict.pid}, which Core no longer tracks`);
  }
  if (verdict.kind === "stop") {
    const latest = await deps.findHolder(req.port);
    const identity = latest?.pid === verdict.pid ? await deps.verifyHolder?.(latest, req) : null;
    if (!identity || !(await judgeEnginePid(verdict.pid, identity)).signal) return move(req, deps, "port holder identity changed before stop");
    req.signal?.throwIfAborted();
    await deps.stopProcess(verdict.pid, identity);
    if (await waitClosed(req.port, deps)) {
      return { kind: "stopped", pid: verdict.pid, why: verdict.why };
    }
    return move(req, deps, `${verdict.why}, but it did not release the port`);
  }
  return move(req, deps, verdict.why);
}

type Verdict =
  | { kind: "adopt"; pid: number; legacy?: RecordedEnginePid; owned?: ChildProcess }
  | { kind: "stop-owned"; pid: number; child: ChildProcess }
  | { kind: "recover"; pid: number; why: string }
  | { kind: "stop"; pid: number; why: string }
  | { kind: "leave"; why: string };

function ownPidPath(req: ReclaimRequest): string {
  return req.role === "embedding" ? resolveEmbeddingPidFilePath(req.ownDataDir) : resolvePidFilePath(req.ownDataDir);
}

async function judgeHolder(
  req: ReclaimRequest,
  holder: PortHolder | null,
  deps: ReclaimDeps,
): Promise<Verdict> {
  if (!holder) {
    return { kind: "leave", why: `port ${req.port} is held by a process that could not be identified` };
  }
  // The name, not the path: the line has to fit a feed row, and the
  // state dir — the part that matters for an atomic-agent holder — is
  // named separately below.
  const who = `pid ${holder.pid} (${holder.executable ? basename(holder.executable) : "unknown executable"})`;
  const child = !holder.coreManaged ? ownedEngineChild(ownPidPath(req), holder.pid) : undefined;
  if (child) {
    const served = await deps.servedModels(req.port);
    if (served?.includes(req.alias) && sameLoraAdapter(req, deps, holder.pid) && (!deps.healthy || await deps.healthy(req.port))) return { kind: "adopt", pid: holder.pid, owned: child };
    return { kind: "stop-owned", pid: holder.pid, child };
  }
  if (!holder.atagDataDir) {
    const image = holder.executable;
    const previous = image && (image.endsWith(" (deleted)") || basename(dirname(image)).toLowerCase() === "backend.old")
      ? atagDataDirOf(image, undefined, true) : null;
    if (previous && deps.samePath(previous, req.ownDataDir)) {
      return { kind: "leave", why: manualStop(req.port, holder.pid, `port ${req.port} has a previous managed engine image, but no registered start can be verified`) };
    }
    return { kind: "leave", why: manualStop(req.port, holder.pid, `port ${req.port} is held by ${who}, which is not an atomic-agent server`, false) };
  }
  if (holder.coreManaged) {
    // Core owns its children: no signal from here. A live session was
    // handled above, so this one outlived a crashed Core.
    if (deps.samePath(holder.atagDataDir, req.ownDataDir)) {
      return { kind: "recover", pid: holder.pid, why: `restarted Atomic Core to stop ${who}, left running by a Core that exited` };
    }
    return { kind: "leave", why: `port ${req.port} is held by ${who}, which Atomic Core of ${holder.atagDataDir} owns` };
  }
  const identity = await deps.verifyHolder?.(holder, req);
  const verified = identity ? await judgeEnginePid(holder.pid, identity) : null;
  if (!verified?.signal) {
    // Adoption sends no signals and probes without credentials. Only an actual
    // legacy PID record for our own listening engine can enter this recovery.
    if ((!verified || verified.why === "unknown") && deps.samePath(holder.atagDataDir, req.ownDataDir) && deps.registerIdentity) {
      const legacy = await deps.legacyIdentity?.(req, holder);
      if (legacy && await deps.healthy?.(req.port) && (await deps.servedModels(req.port))?.includes(req.alias) && sameLoraAdapter(req, deps, holder.pid)) {
        return { kind: "adopt", pid: holder.pid, legacy };
      }
    }
    return { kind: "leave", why: manualStop(req.port, holder.pid, `port ${req.port} has no verified managed process identity`, deps.samePath(holder.atagDataDir, req.ownDataDir) && (!verified || verified.why === "unknown")) };
  }
  if (deps.samePath(holder.atagDataDir, req.ownDataDir)) {
    const served = await deps.servedModels(req.port);
    if (served !== null && served.includes(req.alias) && (!deps.healthy || await deps.healthy(req.port))) {
      if (sameLoraAdapter(req, deps, holder.pid)) return { kind: "adopt", pid: holder.pid };
      return {
        kind: "stop",
        pid: holder.pid,
        why: `stopped our own llama-server ${who}: it was launched with another LoRA adapter`,
      };
    }
    return {
      kind: "stop",
      pid: holder.pid,
      why: served?.includes(req.alias)
        ? `stopped our own llama-server ${who}: its health check did not pass`
        : `stopped our own llama-server ${who}: it served ${served?.join(", ") || "another model"}, not ${req.alias}`,
    };
  }
  if (deps.liveSessions(holder.atagDataDir) || (await deps.stateDirInUse(holder.atagDataDir))) {
    return {
      kind: "leave",
      why: `port ${req.port} is held by ${who}, which another running atomic-agent (${holder.atagDataDir}) is using`,
    };
  }
  return {
    kind: "stop",
    pid: holder.pid,
    why: `stopped a leftover llama-server ${who}: nothing of ${holder.atagDataDir} is running`,
  };
}

/** Whether the server `pid` carries the adapter the launch wants (ATO-1106). */
function sameLoraAdapter(req: ReclaimRequest, deps: ReclaimDeps, pid: number): boolean {
  if (req.loraAdapter === undefined || !deps.launchedLoraAdapter) return true;
  return deps.launchedLoraAdapter(req.ownDataDir, pid) === req.loraAdapter;
}

/**
 * The adapter key in the launch record of `pid`; `null` for none, an
 * unreadable record or one of another pid (a server started before the
 * key existed was launched without an adapter).
 */
function readLaunchedLoraAdapter(dataDir: string, pid: number): string | null {
  try {
    const record = JSON.parse(readFileSync(resolveLaunchFilePath(dataDir), "utf-8")) as {
      pid?: unknown;
      loraAdapter?: unknown;
    };
    return record.pid === pid && typeof record.loraAdapter === "string" ? record.loraAdapter : null;
  } catch {
    return null;
  }
}

async function waitClosed(port: number, deps: ReclaimDeps): Promise<boolean> {
  const deadline = Date.now() + (deps.waitMs ?? 5000);
  while (Date.now() < deadline) {
    if (!(await deps.portOpen(port))) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return !(await deps.portOpen(port));
}

async function move(
  req: ReclaimRequest,
  deps: ReclaimDeps,
  why: string,
): Promise<ReclaimOutcome> {
  if (req.move === false) return { kind: "held", why };
  for (let p = req.port + 1; p < req.port + 64 && p <= 65_535; p += 1) {
    if (req.avoidPorts.includes(p)) continue;
    if (!(await deps.portOpen(p))) return { kind: "moved", port: p, why };
  }
  throw new Error(`${why}; no free port found near ${req.port}`);
}

// The port probe lives with the stop's release wait, which uses it too.
export { isPortOpen };

/**
 * SIGTERM, up to 5 s grace, then SIGKILL (`taskkill /F` on Windows).
 * The pid is looked at once more first: the holder was named a moment
 * ago, but a pid that is now this process, its parent or no llama-server
 * is left alone, and the port check after it moves the port (ATO-2766).
 */
export async function stopProcess(pid: number, identity: EnginePidDeps = {}): Promise<void> {
  if (!(await judgeEnginePid(pid, identity)).signal) return;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
        timeout: 5000,
        stdio: "ignore",
      });
    } catch {
      /* gone already, or not ours to kill — the port check decides */
    }
    return;
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  try {
    if ((await judgeEnginePid(pid, identity)).signal) process.kill(pid, "SIGKILL");
  } catch {
    /* exited on its own at the last moment */
  }
}

function manualStop(port: number, pid: number, reason: string, managedCandidate = true, holdsPort = true): string {
  return engineStopWarning(port, pid, reason, managedCandidate, holdsPort);
}

function samePath(a: string, b: string): boolean {
  const real = (p: string) => {
    try {
      return realpathSync.native(p);
    } catch {
      return p;
    }
  };
  const normalize = (p: string) => process.platform === "win32" ? real(p).replaceAll("\\", "/").toLowerCase() : real(p);
  return normalize(a) === normalize(b);
}

export function defaultReclaimDeps(): ReclaimDeps {
  return {
    findHolder: findRegisteredEnginePortHolder,
    verifyHolder: async (holder, req) => {
      if (!holder.atagDataDir) return null;
      if (req && samePath(holder.atagDataDir, req.ownDataDir)) {
        for (const path of [resolvePidFilePath(req.ownDataDir), resolveEmbeddingPidFilePath(req.ownDataDir)]) {
          const record = readRecordedEnginePid(path);
          if (record?.pid === holder.pid) return { ...await engineStopIdentity(holder.pid, path, req.ownDataDir, { deadlineMs: Date.now() + 3000 }), record: readRecordedEnginePid(path) };
        }
      }
      return recordedEngineHolderIdentity(holder.pid, holder.atagDataDir);
    },
    legacyIdentity: async (req, holder) => {
      const pidPath = req.role === "embedding" ? resolveEmbeddingPidFilePath(req.ownDataDir) : resolvePidFilePath(req.ownDataDir);
      try { if (Number(readFileSync(pidPath, "utf8").trim()) !== holder.pid) return null; }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null; }
      if (!holder.executable || !isEngineImage(holder.executable) ||
          !existsSync(resolveVersionFilePath(req.ownDataDir)) ||
          !samePath(holder.executable, resolveServerBinPath(req.ownDataDir, process.platform === "win32" ? "llama-server.exe" : "llama-server"))) return null;
      const current = await readEngineIdentity(holder.pid);
      if (!current.pidExecutable || !samePath(current.pidExecutable, holder.executable)) return null;
      const record = { ...current, pid: holder.pid };
      return (await judgeEnginePid(holder.pid, { record, readIdentity: async () => current })).signal ? record : null;
    },
    healthy: async port => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
        await response.body?.cancel();
        return response.ok;
      } catch { return false; }
    },
    registerIdentity: (req, record) => writeRecordedEnginePid(req.role === "embedding" ? resolveEmbeddingPidFilePath(req.ownDataDir) : resolvePidFilePath(req.ownDataDir), record),
    servedModels: (port) => fetchServedModelIds(port),
    stateDirInUse: (dir) => isStateDirInUse(dir),
    liveSessions: (dir) => hasOtherLiveSessions(dir),
    stopProcess,
    portOpen: isPortOpen,
    writePidFile: (dataDir, role, pid) =>
      writeFileSync(
        role === "embedding"
          ? resolveEmbeddingPidFilePath(dataDir)
          : resolvePidFilePath(dataDir),
        String(pid),
        "utf-8",
      ),
    samePath,
    coreSessionOnPort: (dataDir, port) => {
      for (const role of ["chat", "embedding"] as const) {
        const session = readCoreSession(dataDir, role);
        if (session && session.port === port) return { role, pid: session.pid, modelId: session.model_id };
      }
      return null;
    },
    validateCoreSession: (req, session, adopt) => withCoreOperation(req.ownDataDir, async () => {
      const record = readCoreSession(req.ownDataDir, session.role);
      if (!record || record.pid !== session.pid || record.port !== req.port || record.model_id !== session.modelId) return false;
      const holder = await findRegisteredEnginePortHolder(req.port);
      if (holder?.pid !== record.pid || !holder.coreManaged || !holder.atagDataDir ||
          !samePath(holder.atagDataDir, req.ownDataDir) ||
          !(await judgeEnginePid(record.pid, { record, deadlineMs: Date.now() + 3000 })).signal) return false;
      const latest = await findRegisteredEnginePortHolder(req.port);
      if (latest?.pid !== record.pid || JSON.stringify(readCoreSession(req.ownDataDir, session.role)) !== JSON.stringify(record)) return false;
      req.signal?.throwIfAborted();
      if (adopt) writeFileSync(ownPidPath(req), String(record.pid), "utf8");
      return true;
    }),
    stopCoreRole: (dataDir, role) => stopCoreSession(dataDir, role),
    recoverCore: (dataDir) => recoverOrphanedCoreSessions(dataDir),
    launchedLoraAdapter: readLaunchedLoraAdapter,
  };
}

/** One feed line per decision; `null` when there was nothing to decide. */
export function describeReclaim(
  outcome: ReclaimOutcome,
  label: string,
  port: number,
): string | null {
  switch (outcome.kind) {
    case "free":
      return null;
    case "adopted":
      return `local-llm: ${label} — adopted our own server already on port ${port} (pid ${outcome.pid})`;
    case "stopped":
      return `local-llm: ${label} — ${outcome.why}`;
    case "moved":
      // Outcome first: the reason can be long, and a feed row is cut.
      return `local-llm: ${label} on port ${outcome.port} (saved to config) — ${outcome.why}`;
    case "held":
      return `local-llm: ${label} kept port ${port}: ${outcome.why}`;
  }
}
