import { sessionBirthId } from "../../session/session-state.js";
import { SHARED_URL_SEND_SITES } from "../../tools/os/web/url-data-guard.js";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { AtomicAgentConfig } from "../../config/index.js";
import { workerPolicyStampFromFrame } from "../session-provider-policy.js";
import { describeSessionPinsFix, SessionPinsReadError, SessionStore, createEmptySessionState, createFusionWorkerSession, pruneSessions, readSessionPins, type FusionWorkerMeta, type SessionState } from "../../session/index.js";
import { WEBHOOK_SESSIONS_FILENAME } from "../../http/webhook-session-store.js";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import type { ShellJobRegistry } from "../../tools/os/shell/shell-jobs.js";
import { ToolOutputSpill } from "../../tools/tool-output-spill.js";
import { FileCheckpointStore, fileCheckpointsRoot } from "../../tools/os/fs/fs-checkpoint-store.js";
import type { createRuntimeTraces } from "./runtime-traces.js";
import { FUSION_RUNS_DIR_NAME, FusionRunStore } from "../../tools/fusion/run-checkpoint.js";
import { removeIncognitoTrace, sweepOrphanIncognitoSessions } from "../incognito-sessions.js";
import { projectStoreForStateDir, type SessionProjectStore } from "../../session/session-project-store.js";
import { forgetPrivacyVault } from "../../privacy/index.js";

/** Try each private artifact even when another one is temporarily locked. */
function removeIncognitoCompanionArtifacts(
  id: string,
  traceRemoved: boolean,
  fusionRuns?: Pick<FusionRunStore, "removeForSession">,
  outputSpill?: Pick<ToolOutputSpill, "removeSession">,
): void {
  try {
    fusionRuns?.removeForSession(id, true);
  } finally {
    outputSpill?.removeSession(id, true);
  }
  if (!traceRemoved) throw new Error("incognito trace removal failed");
}

/** The fusion project store every runtime surface shares (issue #109). */
export function runtimeProjectStore(config: AtomicAgentConfig): SessionProjectStore {
  return projectStoreForStateDir(config.paths.stateDir);
}

export async function prepareRuntimeSessionStore(
  config: AtomicAgentConfig,
  logger: StructuredLogger,
  fileCheckpoints = new FileCheckpointStore(fileCheckpointsRoot(config.paths.stateDir)),
  outputSpill = new ToolOutputSpill(),
  onRetainedIncognito?: (ids: readonly string[]) => void,
) {
  // Constructed before the tool registry: `os.fs.locate_project`
  // (issue #77) reads recent-session working dirs through the
  // column-only `listRecentWorkingDirs` projection, so the store must
  // exist by the time `registerOsTools` wires the closure below.
  // Issue #109: fusion projects live in their folder's store, decisions in the state dir.
  const sessionStore = new SessionStore({ projectStore: runtimeProjectStore(config) });
  if (sessionStore.turnMarksUnavailable !== null) {
    // The first open after an upgrade adds the `turn_owner` column, and
    // could not this time. The runtime runs without turn marks — as it
    // did before they existed — and the next start tries again.
    logger.warn("session turn marks unavailable for this run", {
      error: sessionStore.turnMarksUnavailable,
    });
  }
  // A row still marked `running` by a process that is gone is a turn that
  // will never write its end — the app was killed or crashed mid-turn —
  // and every list would show it running for ever. End those before
  // anything reads the table (the retention pass below included: it
  // never prunes a live row, so a ghost would also be kept for ever).
  // Rows a live process still owns — a second window, a `serve` beside a
  // TUI — are left alone. Never blocks boot.
  try {
    const recovered = sessionStore.recoverInterruptedTurns();
    if (recovered.length > 0) {
      // Their steps up to the last checkpoint are kept (ATO-1109): the
      // task runner continues the ones a durable task was running.
      const checkpointed = recovered.filter(
        (id) => sessionStore.readTurnProgress(id) !== null,
      );
      logger.info("sessions left mid-turn by a stopped agent marked cancelled", {
        count: recovered.length,
        sessionIds: recovered.join(","),
        checkpointed: checkpointed.length,
      });
    }
  } catch (err) {
    logger.warn("could not end sessions left mid-turn; continuing", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  // At boot, remove abandoned incognito chats and the state they own.
  const fusionRuns = new FusionRunStore({ dir: join(config.paths.stateDir, FUSION_RUNS_DIR_NAME) });
  await fileCheckpoints.retryIncognitoRemovals(error => {
    logger.warn("could not retry incognito artifact removal", {
      error: error instanceof Error ? error.message : String(error),
    });
  }, id => {
    const traceRemoved = !config.paths.tracesDir || removeIncognitoTrace(config.paths.tracesDir, id);
    removeIncognitoCompanionArtifacts(id, traceRemoved, fusionRuns, outputSpill);
  }, id => !sessionStore.hasSession(id));
  const { retained } = await sweepOrphanIncognitoSessions(
    sessionStore, config.paths.tracesDir, logger, config.paths.tasksDbFile,
    { staleAfterMs: config.tasks.staleAfterMs },
    (id, traceRemoved) => fileCheckpoints.removeIncognitoSession(id,
      () => removeIncognitoCompanionArtifacts(id, traceRemoved, fusionRuns, outputSpill)),
  );
  onRetainedIncognito?.(retained);
  // `sessions.sqlite` and the traces beside it are the only state this
  // runtime never shrinks (§"Session retention"). One bounded pass here,
  // opt-in, and wrapped so that a prune can never be the reason a
  // runtime fails to start — a retention pass that throws costs the
  // operator nothing but disk.
  if (config.sessions.retention.enabled) {
    try {
      // Read here, not inside the prune: what points at a session is
      // this runtime's knowledge, and both files are read before the
      // stores that own them exist (the task queue and the webhook
      // map are both built hundreds of lines below). A pin file that
      // exists but cannot be read skips this pass: pruning with an
      // empty keep-list could take a session a binding still uses.
      let keepSessionIds: string[];
      try {
        keepSessionIds = readSessionPins({
          tasksDbFile: config.paths.tasksDbFile,
          webhookSessionsFile: resolve(
            config.paths.stateDir,
            WEBHOOK_SESSIONS_FILENAME,
          ),
        });
      } catch (err) {
        if (!(err instanceof SessionPinsReadError)) throw err;
        // Every boot skips again until the file reads, so the warning
        // carries the fix; `atomic-agent doctor` reports the same.
        logger.warn("session retention skipped: could not read session pins", {
          source: err.source,
          path: err.path,
          reason: err.reason,
          fix: describeSessionPinsFix(err),
        });
        return sessionStore;
      }
      const pruned = pruneSessions({
        db: sessionStore.getDatabaseHandleForRetention(),
        maxAgeDays: config.sessions.retention.maxAgeDays,
        maxRows: config.sessions.retention.maxRows,
        tracesDir: config.paths.tracesDir,
        keepSessionIds,
      });
      // Nothing on a no-op: an install inside its retention window would
      // otherwise log a line every boot saying it did nothing.
      if (pruned.deleted > 0) {
        logger.info("pruned sessions past retention", {
          ...pruned,
          maxAgeDays: config.sessions.retention.maxAgeDays,
          maxRows: config.sessions.retention.maxRows,
        });
      }
    } catch (err) {
      logger.warn("session retention pass failed; continuing", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return sessionStore;
}

export function installRuntimeSessionDelete(
  sessionStore: Pick<SessionStore, "delete"> & Partial<Pick<SessionStore, "isIncognito">>,
  dropRecorder: ReturnType<typeof createRuntimeTraces>["dropRecorder"],
  shellJobs: Pick<ShellJobRegistry, "endSession">,
  outputSpill?: Pick<ToolOutputSpill, "removeSession">,
  fileCheckpoints?: Pick<FileCheckpointStore, "removeSession"> &
    Partial<Pick<FileCheckpointStore, "markIncognitoRemoval" | "finishIncognitoRemoval">>,
  incognito?: {
    tracesDir: string | null | undefined;
    logger: Pick<StructuredLogger, "warn">;
    fusionRuns?: Pick<FusionRunStore, "removeForSession">;
  },
) {
  // Drop a session's trace recorder — and stop its detached shell jobs,
  // kept ones included — when the session itself is deleted, so the map
  // shrinks on teardown instead of relying on the cap to push entries
  // out. Wrapped here rather than at each call site (the TUI and the
  // HTTP route both delete sessions) so every caller gets it.
  const deleteSession = sessionStore.delete.bind(sessionStore);
  sessionStore.delete = (id: string): void => {
    dropRecorder(id);
    shellJobs.endSession(id);
    SHARED_URL_SEND_SITES.clearSession(id);
    // The full outputs its clipped results were saved to (ATO-663).
    // Best effort and never throws.
    // The copies of files taken before the chat's edits (ATO-1501): they
    // can hold what the user's files said before, so they leave with the
    // chat instead of waiting for the 30-day sweep. Best effort, async,
    // and never throws into the delete.
    if (incognito && sessionStore.isIncognito?.(id) &&
        fileCheckpoints?.markIncognitoRemoval && fileCheckpoints.finishIncognitoRemoval) {
      fileCheckpoints.markIncognitoRemoval(id);
      const traceRemoved = !incognito.tracesDir || removeIncognitoTrace(incognito.tracesDir, id);
      void fileCheckpoints.finishIncognitoRemoval(id,
        () => removeIncognitoCompanionArtifacts(id, traceRemoved, incognito.fusionRuns, outputSpill),
      ).catch(error => incognito.logger.warn("could not remove artifacts of a closed incognito chat", {
        sessionId: id,
        error: error instanceof Error ? error.message : String(error),
      }));
    } else {
      outputSpill?.removeSession(id);
      if (fileCheckpoints) void (async () => fileCheckpoints.removeSession(id))().catch(() => undefined);
    }
    deleteSession(id);
    // Its Privacy Shield placeholders (ATO-1083), memory only.
    forgetPrivacyVault(id);
  };
}

export function createRuntimeSessionFactories(
  workingDir: string,
  sessionStore: Pick<SessionStore, "save"> & Partial<Pick<SessionStore, "newIncognitoMark">>,
  ensureRecorder: ReturnType<typeof createRuntimeTraces>["ensureRecorder"],
) {
  const deferred = new WeakMap<SessionState, { id: string; birth: string }>();
  const ownsDeferredSession = (state: SessionState): boolean => {
    const born = deferred.get(state);
    return born !== undefined && born.id === state.id && born.birth === sessionBirthId(state) && state.turns.length === 0 && state.turnCount === 0;
  };
  const createSession = (
    input: { metadata?: Record<string, unknown>; persist?: boolean; incognito?: boolean; workingDir?: string } = {},
  ): SessionState => {
    // ATO-586: owned by this process, so the next start can tell a chat
    // a crash left behind from one another window still holds.
    if (input.incognito === true && !sessionStore.newIncognitoMark) {
      throw new Error("incognito chats need a session store that can mark them");
    }
    const incognito = input.incognito === true ? sessionStore.newIncognitoMark!() : undefined;
    const state = createEmptySessionState({
      id: `s-${randomUUID()}`,
      // A session another session creates (a task's, or a chat opened on
      // another chat's behalf by sessions.send) keeps its caller's folder
      // (issue #33, `childSessionSeed`; ATO-570); otherwise the runtime's.
      workingDir: input.workingDir ?? workingDir,
      ...(input.metadata ? { metadata: input.metadata } : {}),
      ...(incognito ? { incognito } : {}),
    });
    // Deferred: the first turn writes the row and opens the recorder, so
    // an allocation nobody speaks to leaves nothing behind — neither a
    // row nor a trace file. See `AgentRuntime.createSession`.
    if (input.persist === false) { deferred.set(state, { id: state.id, birth: sessionBirthId(state) }); return state; }
    sessionStore.save(state);
    ensureRecorder(state);
    return state;
  };

  // In memory only: no `sessionStore.save`, no `ensureRecorder`. The
  // worker stamp is what `executeTurn` keys its skips on.
  // The folder and the cloud-workspace flag are separate: a local worker
  // runs in its parent's folder without inheriting a workspace (#1121).
  const createEphemeralSession = (
    meta: FusionWorkerMeta,
    dir?: string,
    inheritWorkspace: boolean = dir !== undefined,
  ): SessionState => {
    // The parent's provider policy, stamped at fan-out (issue #33): this
    // runs inside the parent turn's frame. The worker obeys it wherever it
    // runs; its own folder (often a temp copy) is never matched again.
    const stamp = meta.providerPolicy !== undefined ? meta.providerPolicy : workerPolicyStampFromFrame();
    const stamped = stamp === undefined ? meta : { ...meta, providerPolicy: stamp };
    return {
      ...createFusionWorkerSession({ workingDir: dir ?? workingDir, meta: stamped }),
      ...(inheritWorkspace ? { inheritedWorkspace: true } : {}),
    };
  };

  return { createSession, createEphemeralSession, ownsDeferredSession };
}
