import { approvalActors, type ApprovalActors } from "../../approval/approval-actors.js";
import { mediaTextUnavailable, type createMediaTextConsumer } from "../media-text-consumer.js";
import { SCENARIO_DISABLED, type createScenarioConsumer, type ScenarioPresentation, type ScenarioCommandResult } from "../scenario-consumer.js";
import { releasePrivacyVault, linkPrivacyVault, pinPrivacyVault, unlinkPrivacyVault, withPrivacyShieldTurn } from "../../privacy/index.js";
import { SHARED_URL_SEND_SITES } from "../../tools/os/web/url-data-guard.js";
import { projectFolderOf } from "../../session/project-folder.js";
import type { AtomicAgentConfig } from "../../config/index.js";
import { getConfig } from "../../config/index.js";
import type { AgentLoop } from "../../agent/agent-loop.js";
import type { AgentLoopEvent, RunTurnResult } from "../../agent/agent-contract.js";
import type { LlmStreamParams } from "../../agent/step/step-contract.js";
import { memoryReadOnlyToolFilter } from "../../agent/tool-resource-class.js";
import { promptOnlyToolFilter } from "../../agent/step/prompt-only-tool-filter.js";
import type { CompletionResult } from "../../llm/llama-server-client.js";
import type { ReasoningEffort } from "../../llm/provider/completion-types.js";
import type { SlotManager } from "../../llm/slot-manager.js";
import type { ProviderRegistry } from "../../llm/provider/index.js";
import { resolveLlmConfig } from "../../llm/provider/index.js";
import type { ProviderFallbackChain } from "../../llm/fallback/index.js";
import { INTERRUPTED_TURN_ENDING, type SessionStore } from "../../session/session-store.js";
import { NO_REVIEWER, TEAM_PICKS_REVIEWER, withSessionFusionDirector, withSessionFusionReviewer, withSessionFusionWorker } from "../../session/session-fusion-team.js";
import { cliToolsReviewerWhy, isOrchestratorLeg, codexDirectorNoticeText, directorPickedNoticeText, isCodexCliProvider, resolveSessionReviewer, resolveSessionWorker, sessionDirectorChoice, sessionDirectorOptions, teamMemberByRef, type SessionTeamChoice, type SessionTeamChoices } from "../session-director.js";
import { isIncognitoSession, readFusionWorkerMeta, SESSION_LLM_METADATA_KEY, SESSION_ROUTE_METADATA_KEY, readSessionRoute, resolveTurnRoute, SESSION_TITLE_METADATA_KEY, SESSION_TITLE_TIMEOUT_MS, generateSessionTitle, readSessionTitle, shouldNameSession, type SessionLlmStamp, type SessionRoute, type SessionState } from "../../session/index.js";
import type { TeamMember } from "../../llm/run-mode/index.js";
import { renderRouteChangeNote } from "../../prompt/route-change-note.js";
import { applySessionProject, type SessionProject } from "../../session/session-project.js";
import { previousReplyText, workerRequestRecord } from "../../prompt/request-section.js";
import { pickOriginalRequest, surfaceShowsProjectGates, withProjectToolVisibility } from "../../tools/fusion/index.js";
import { PROJECT_GATES_METADATA_KEY, readProjectGatesCapability, releaseHeldPlan, withProject } from "../../session/session-project.js";
import type { ToolRole } from "../../tools/tool-roles.js";
import { currentBrowserScope, endBrowserWorker, isAttendedTurn, runInBrowserScope } from "../../tools/browser/browser-run-scope.js";
import type { ShellJobRegistry } from "../../tools/os/shell/shell-jobs.js";
import { captureMessageSent, type AnalyticsStateStore, type LocalEngine, type TurnUsageMeter, type TurnUsageSnapshot } from "../../analytics/index.js";
import type { SessionUsageLedger } from "../../session/usage-meter.js";
import { providerIdIsLlamaServer } from "../../llm/provider/registry/active-text-provider.js";
import { perTurnModelRefusal } from "../per-turn-model.js";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import type { AgentMetrics } from "../../tracing/agent-metrics.js";
import { wakeReasonSource, type TurnController, type TurnEventHook, type TurnOrigin } from "../turn-controller.js";
import type { SteeringInbox } from "../steering-inbox.js";
import { TurnsInFlight } from "../turns-in-flight.js";
import { checkpointState, turnProgressFor, type TurnCheckpointOptions } from "../turn-checkpoints.js";
import type { TurnProgress } from "../../session/turn-progress.js";
import type { createRuntimeTraces } from "./runtime-traces.js";
import type { createRuntimeObservability } from "./runtime-observability.js";
import type { RuntimeProviders } from "./runtime-inference.js";
import { captureModelModePolicy, resolveModelMode, type ModelModePolicy } from "../../llm/model-mode.js";
import type { GoalSpec, GoalState } from "../../agent/goal/index.js";
import { createRuntimeGoalRunner } from "./runtime-goal.js";
import { createNextStepSuggester } from "./runtime-next-step.js";
import type { createExperienceReviewer } from "./runtime-experience-review.js";
import { sameSideCallProvider } from "./turn-sidecall-provider.js";
import { routeTurnProvider } from "./runtime-turn-router.js";
import { assertProviderAllowed, currentPolicyAllows, currentProviderPolicy, runWithProviderPolicy } from "../../llm/provider-policy.js";
import { ChannelRestrictedError, type SessionProviderPolicy } from "../session-provider-policy.js";
import type { SessionReadTaint } from "../session-read-taint.js";
import { READ_TAINT_METADATA_KEY, withReadTaintFrom } from "../../session/stored-read-taint.js";
import { fusionPolicyDegradation, withoutFusionDelegate } from "../fusion-policy-degradation.js";
import { answerChannelForOrigin, type AnswerChannel } from "../../prompt/answer-style.js";
import type { RequestBudgetNotices } from "../request-budget-notices.js";
import { surfaceShowsQuestions, withAskUserVisibility } from "../../tools/conversation/ask-user-surface.js";
import { currentTaskBoardAttempt, withTaskBoardAttempt, type TaskBoardAttempt } from "../../tasks/index.js";
import { sessionBirthId } from "../../session/session-state.js";
import { withBoardCardVisibility } from "../../tools/tasks/board-card-visibility.js";

export function prepareRuntimeTurnState() {
  /**
   * In-flight session-naming calls, so teardown can cut them.
   *
   * `nameSession` is fired as a bare `void` at the end of a turn and
   * only reads and writes the session store once its completion comes
   * back — up to `SESSION_TITLE_TIMEOUT_MS` later. `shutdown` closes
   * that store, so a call still in flight is the reflection race again:
   * aborting here settles the completion instead of leaving a side-call
   * slot and an HTTP read outstanding while the runtime goes away.
   *
   * The abort is not what keeps the store write safe — an abort a
   * provider ignores would still let the continuation run. That is
   * `shutdownCalled`'s job, checked on both sides of the completion.
   */
  const pendingSessionNamings = new Set<AbortController>();
  /**
   * The turns `executeTurn` is running, so `shutdown` can let the ones
   * their hosts stopped write their own end before the session store
   * closes (`TurnsInFlight`).
   */
  const turnsInFlight = new TurnsInFlight();

  return { pendingSessionNamings, turnsInFlight };
}

export type RuntimeTurnState = ReturnType<typeof prepareRuntimeTurnState>;

type RuntimeTraces = ReturnType<typeof createRuntimeTraces>;

export interface RuntimeTurnDependencies {
  scenarioConsumer?: ReturnType<typeof createScenarioConsumer>;
  mediaTextConsumer?: () => ReturnType<typeof createMediaTextConsumer>;
  scenarioApprovals?: Pick<import("../../approval/approval-gate.js").ApprovalGate, "isolateSessionGrants">;
  /** Host grant lifecycle; absent in narrow embedders means no turn write grant can be minted. */
  turnWriteGrants?: import("../../approval/turn-write-grants.js").TurnWriteGrants;
  sessions: {
    sessionStore: Pick<SessionStore, "save" | "load" | "beginTurn" | "releaseTurn" | "finishTurn" | "checkpointTurn">
      & Partial<Pick<SessionStore, "loadHeadlessResume" | "canAcceptSessionBirth">>;
    ownsDeferredSession?: (state: SessionState) => boolean;
    turnContext: RuntimeTraces["turnContext"];
    turnRequests: Map<string, string>;
    /**
     * The agent's reply before the message that started each running
     * turn, for the input guard (ATO-860). Omitted (tests, embedders):
     * nothing is recorded and only the user's own words lift it.
     */
    turnPreviousReplies?: Map<string, string>;
    /**
     * Sessions whose running turn cannot show an `ask_user` card
     * (ATO-489): the tool answers there at once. Omitted (tests,
     * embedders): nothing is recorded and the tool is only hidden.
     */
    turnsWithoutQuestions?: Set<string>;
  };
  execution: {
    loop: Pick<AgentLoop, "runTurn">;
    turnController: Pick<TurnController, "enqueue">;
    steeringInbox: Pick<SteeringInbox, "push">;
    shellJobs: Pick<ShellJobRegistry, "endSession" | "endTurn">;
    slotManager: Pick<SlotManager, "sideCallSlotId" | "release">;
    llmComplete: (params: LlmStreamParams) => Promise<CompletionResult>;
  };
  inference: {
    providerRegistry: Pick<ProviderRegistry, "getProvider" | "activeText">;
    resolveActiveLlmSlice: RuntimeProviders["resolveActiveLlmSlice"];
    resolveCurrentRunMode: RuntimeProviders["resolveCurrentRunMode"];
    resolveRouteVision: RuntimeProviders["resolveRouteVision"];
    resolveActiveModelName: RuntimeProviders["resolveActiveModelName"];
    fallbackChain: Pick<ProviderFallbackChain, "standingOverrideFor" | "setTurnPrimary">;
    /** Per-folder provider constraints (issue #33); absent in narrow test rigs. */
    sessionProviderPolicy?: SessionProviderPolicy;
    /** Read taint of per-folder constraints (issue #33 group C); absent in narrow test rigs. */
    sessionReadTaint?: SessionReadTaint;
    /**
     * The constraint-scope back-fill of durable memory (issue #33 §5):
     * re-run before a turn when `projects.constraints` changed since its
     * last run, so rows of a folder constrained while the runtime is up
     * are tagged before the turn can recall them.
     */
    constraintScopeBackfill?: { ensure(): unknown };
    /**
     * Whether a fusion team member can answer now (issue #37): its
     * provider is registered and a subscription CLI is not known to be
     * missing or signed out (`liveTeamReachability`, a background-checked
     * cache, never a probe in the turn). Absent: registered is enough.
     */
    teamMemberReachable?: (member: TeamMember) => boolean;
    /** True when today's spend ceiling refuses a paid link now (ATO-649); the router passes over it. */
    dailyLimitRefuses?: (providerId: string) => boolean;
    budgetNotices?: RequestBudgetNotices;
    /**
     * The team choice of each running turn (issue #37): set here for the
     * turn so ambient readers (the live run mode `fusion.delegate` reads
     * its director from) see the session's director. Absent in narrow
     * test rigs: the director still leads the turn, nothing ambient sees it.
     */
    sessionTeam?: SessionTeamChoices;
  };
  traces: Partial<Pick<RuntimeTraces, "touchRecorder">> & Pick<RuntimeTraces, "ensureRecorder" | "pinSession" | "readContextUsage" | "clearContextUsage" | "releaseSession">;
  telemetry: {
    observability: Pick<ReturnType<typeof createRuntimeObservability>, "getAnalytics">;
    analyticsStateStore: AnalyticsStateStore;
    turnUsageMeter: TurnUsageMeter;
    /** Session spend and account limits (ATO-569); absent in narrow test rigs. */
    sessionUsage?: SessionUsageLedger;
    /** Turn counts and durations (ATO-646); absent in narrow test rigs. */
    metrics?: Pick<AgentMetrics, "recordTurn">;
  };
  state: RuntimeTurnState;
  experienceReview?: Pick<ReturnType<typeof createExperienceReviewer>, "maybeReview" | "whenIdle" | "withTurn">;
  lifecycle: { isShutdown(): boolean; isStopping?(): boolean };
  logger: StructuredLogger;
  /**
   * Session-scoped events the turn service itself raises, routed like the
   * loop's own: the fusion director notice (issue #37) and events that land
   * after the turn ended, such as the next-step suggestion (ATO-1093).
   * Absent in narrow test rigs: nothing is said, the suggestion is only stored.
   */
  emitEvent?: (sessionId: string, event: AgentLoopEvent) => void;
  /**
   * After a turn is saved: the fusion project before and after it (issue
   * #39), so the runtime can say `project_gate` when the turn left a new
   * gate. Absent in narrow test rigs.
   */
  onProjectTurnEnd?: (sessionId: string, before: SessionState["project"], after: SessionState["project"]) => void;
  /**
   * Issue #109: the fusion project's folder store. Before a turn the
   * session's project is read from it (another chat may have moved it),
   * and a project-flow chat in a folder that holds one is bound to it.
   */
  projectStore?: import("../../session/session-project-store.js").SessionProjectStore;
}

export function createRuntimeTurnService(
  config: AtomicAgentConfig,
  deps: RuntimeTurnDependencies,
) {
  const { sessionStore, turnContext, turnRequests, turnPreviousReplies, turnsWithoutQuestions } = deps.sessions;
  const { loop, turnController, steeringInbox, shellJobs, slotManager, llmComplete } = deps.execution;
  const { providerRegistry, resolveActiveLlmSlice, resolveCurrentRunMode, resolveRouteVision, resolveActiveModelName, fallbackChain, dailyLimitRefuses } = deps.inference;
  const { traces, lifecycle, logger } = deps;
  const { ensureRecorder } = traces;
  const { observability, analyticsStateStore, turnUsageMeter, sessionUsage } = deps.telemetry;
  const { pendingSessionNamings, turnsInFlight } = deps.state;
  // Owned by this runtime, bounded by active turns; workers share their parent's snapshot.
  const activeActors = new Map<string, ApprovalActors>();
  const turnModelModes = new Map<string, ModelModePolicy>();
  /**
   * The loop-side budget for one turn. An explicit `maxSteps` from a
   * caller (a durable task that pins its own budget, `run --max-steps`)
   * is a *ceiling* that caller chose — honour it as one. Absent that,
   * the config value is the leg length and `agent.task.*` supplies the
   * ceiling, so an ordinary turn runs the task to completion instead of
   * stopping at the first checkpoint. The provider pin and the duration
   * ceiling ride along unchanged.
   */
  const buildLoopTurnBudget = (runOptions: {
    maxSteps?: number;
    signal?: AbortSignal;
    providerId?: string;
    model?: string;
    taskMaxDurationMs?: number;
    taskMaxCostUsd?: number;
    toolFilter?: (name: string) => boolean;
    officePublicationScope?: import("../../tools/os/office/office-publication.js").OfficePublicationScope;
    memoryReadOnly?: boolean;
    toolRole?: ToolRole;
    reasoningEffort?: ReasoningEffort;
    reasoningOverride?: ReasoningEffort;
    maxOutputTokens?: number;
    reasoningBudgetTokens?: number;
    interactive?: boolean;
  }) => ({
    ...(runOptions.officePublicationScope ? { officePublicationScope: runOptions.officePublicationScope } : {}),
    // A person is watching this chat: a model that runs out of memory
    // is restarted only after they say so (ATO-334).
    ...(runOptions.interactive === true ? { localOutOfMemory: "ask" as const } : {}),
    ...(runOptions.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: runOptions.reasoningEffort }),
    ...(runOptions.reasoningOverride === undefined
      ? {}
      : { reasoningOverride: runOptions.reasoningOverride }),
    ...(runOptions.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: runOptions.maxOutputTokens }),
    ...(runOptions.reasoningBudgetTokens === undefined
      ? {}
      : { reasoningBudgetTokens: runOptions.reasoningBudgetTokens }),
    maxSteps: Math.min(
      config.agent.maxSteps,
      runOptions.maxSteps ?? config.agent.maxSteps,
    ),
    ...(runOptions.maxSteps === undefined
      ? {}
      : { taskMaxSteps: runOptions.maxSteps }),
    ...(runOptions.taskMaxDurationMs === undefined
      ? {}
      : { taskMaxDurationMs: runOptions.taskMaxDurationMs }),
    ...(runOptions.taskMaxCostUsd === undefined
      ? {}
      : { taskMaxCostUsd: runOptions.taskMaxCostUsd }),
    ...(runOptions.providerId === undefined
      ? {}
      : { providerId: runOptions.providerId }),
    ...(runOptions.providerId === undefined || runOptions.model === undefined
      ? {}
      : { model: runOptions.model }),
    // A read-only-memory turn (`skill eval`) also loses the memory write
    // tools; the loop skips reflection and the lesson bump for it.
    ...(runOptions.memoryReadOnly === true
      ? { memoryReadOnly: true, toolFilter: memoryReadOnlyToolFilter(runOptions.toolFilter) }
      : runOptions.toolFilter === undefined
        ? {}
        : { toolFilter: runOptions.toolFilter }),
    ...(runOptions.toolRole === undefined
      ? {}
      : { toolRole: runOptions.toolRole }),
    signal: runOptions.signal ?? new AbortController().signal,
  });

  /**
   * A pinned turn must land on the provider it names. The registry is
   * the authority; an id it does not hold would otherwise degrade to the
   * active provider inside `resolveActiveLlmSlice` — for a fusion worker
   * that means silently running on the cloud leg.
   */
  const assertKnownProvider = (
    providerId: string | undefined,
    model: string | undefined,
    worker: ReturnType<typeof readFusionWorkerMeta>,
  ): void => {
    if (providerId === undefined) {
      if (model !== undefined) {
        throw new Error("a per-turn model needs the provider it runs on (providerId)");
      }
      return;
    }
    if (!providerRegistry.getProvider(providerId)) {
      throw new Error(
        `cannot pin turn to llm provider "${providerId}": not configured`,
      );
    }
    if (model === undefined) return;
    // Project pins are cloud-only. Internal Fusion workers can also
    // request a model from a local OpenAI-compatible server.
    // Validate before borrowing the team into the worker's own scope.
    const teamChoice = worker === null ? undefined : deps.inference.sessionTeam?.get(worker.parentSessionId);
    const refusal = perTurnModelRefusal(resolveLlmConfig(getConfig()), providerId, model, {
      fusionWorker: worker !== null,
      ...(teamChoice === undefined ? {} : { teamChoice }),
    });
    if (refusal !== null) throw new Error(refusal);
  };

  /**
   * Ask the model for a short name and store it on the session.
   *
   * Re-reads and re-saves through the store rather than writing the
   * `finished` object it was handed: the call takes a second or two and
   * the next turn may already have saved over it, so the read-modify-
   * write has to happen when the answer arrives, not before.
   */
  const nameSession = async (state: SessionState, providerId: string): Promise<void> => {
    // A turn can finish *during* teardown — `shutdown` aborts the set
    // below and then awaits channel/MCP/browser teardown before the
    // stores close, and a turn completing in that window would register
    // a fresh controller into a set nothing will visit again. Naming a
    // session a quit is already discarding buys nothing, so don't start.
    if (lifecycle.isShutdown()) return;
    // Its own deadline: the turn is over, nothing is waiting on this,
    // and a naming call that hangs must not hold a slot for the next
    // turn to queue behind.
    const abort = new AbortController();
    const timer = setTimeout(
      () => abort.abort(),
      SESSION_TITLE_TIMEOUT_MS,
    ).unref?.();
    void timer;
    // Teardown's handle on this call, dropped again below so a quit
    // after the call has settled aborts nothing.
    pendingSessionNamings.add(abort);
    try {
      const title = await generateSessionTitle(state, {
        complete: async (params) => {
          const result = await llmComplete({
            ...params,
            providerId,
            signal: abort.signal,
          });
          return { content: result.content, ...(result.toolCalls ? { toolCalls: result.toolCalls } : {}) };
        },
        slotId: () => slotManager.sideCallSlotId(),
        // Which wire shape this call has to take. A cloud link answers a
        // bare prompt with an empty `content`, so the title has to be
        // asked for the way every other sub-call asks.
        toolTransport: resolveActiveLlmSlice(providerId).transport,
        serverTemplate: getConfig().localModels.useServerTemplate !== "off",
        onError: (err: unknown) =>
          logger.debug("session naming failed", {
            sessionId: state.id,
            error: err instanceof Error ? err.message : String(err),
          }),
      });
      if (title === null) return;
      // Teardown started while the completion was in flight: the store
      // below is closing, and a name is not worth a write into a runtime
      // that is going away. Keyed on teardown, not on `abort.signal`,
      // because the signal also carries the 20 s deadline — and that
      // deadline exists only to stop a hung call holding a side-call
      // slot, not to veto a title that did arrive. Nothing awaits
      // between here and the save, so the store cannot close under it.
      if (lifecycle.isShutdown()) return;
      const current = sessionStore.load(state.id) ?? state;
      // Lost the race, or someone named it in between: the first name
      // wins, because a label the operator has already navigated by must
      // not move.
      if (readSessionTitle(current.metadata) !== null) return;
      sessionStore.save({
        ...current,
        metadata: {
          ...current.metadata,
          [SESSION_TITLE_METADATA_KEY]: title,
        },
      });
    } catch (err) {
      // `executeTurn` fires this as a bare `void`, so a throw out of the
      // read-modify-write is an unhandled rejection — reported as a
      // crash. Losing the teardown race by a tick is the known one
      // (`TypeError: The database connection is not open`), but naming
      // is a nicety either way: log it and leave the session showing
      // its first prompt.
      logger.warn("session naming failed to store the title", {
        sessionId: state.id,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      pendingSessionNamings.delete(abort);
    }
  };

  // Next-step suggestion (ATO-1093): the namer's path, off unless
  // `tui.nextStepSuggestions` turns it on. Shares the namer's teardown set.
  const nextStep = createNextStepSuggester({
    getConfig,
    sessionStore,
    llmComplete,
    slotManager,
    resolveTransport: (providerId) => resolveActiveLlmSlice(providerId).transport,
    pending: pendingSessionNamings,
    isShutdown: () => lifecycle.isShutdown(),
    ...(deps.emitEvent ? { emitEvent: deps.emitEvent } : {}),
    logger,
  });

  /**
   * Mark the session's row `running` for the turn about to run, so the
   * store says what is happening while it happens and a turn cut off by
   * a kill or a crash is recognised at the next boot
   * (`SessionStore.beginTurn`). Bookkeeping only: a mark that cannot be
   * written must not stop the turn.
   */
  const pendingArchiveCalls = new Map<string, Set<Promise<void>>>();
  const trackArchiveCall = (id: string, call: Promise<void> | undefined): void => {
    if (!call) return;
    const calls = pendingArchiveCalls.get(id) ?? new Set<Promise<void>>();
    pendingArchiveCalls.set(id, calls);
    calls.add(call);
    const settled = () => {
      calls.delete(call);
      if (calls.size === 0) pendingArchiveCalls.delete(id);
    };
    void call.then(settled, settled);
  };

  const releaseCompletedArchive = (state: SessionState): void => {
    const pending = pendingArchiveCalls.get(state.id);
    if (!pending?.size) {
      releasePrivacyVault(state.id);
      return;
    }
    const release = pinPrivacyVault(state.id);
    void Promise.allSettled(pending).then(() => {
      if (lifecycle.isShutdown()) {
        releasePrivacyVault(state.id);
        return;
      }
      const current = sessionStore.load(state.id);
      if (!current || (current.status === "completed" && current.turnCount === state.turnCount)) {
        releasePrivacyVault(state.id);
      }
    }).catch(() => {
      // The store can close while side calls settle.
    }).finally(release);
  };

  const markTurnRunning = (sessionId: string, progress: TurnProgress): void => {
    try {
      sessionStore.beginTurn(sessionId, progress.startedAt, progress);
    } catch (err) {
      logger.warn("could not mark the session running", {
        sessionId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /**
   * `state` with the read taint the turn's tools set so far (issue #74):
   * the read taint (and a Fusion worker's, handed to its orchestrator)
   * lands on the object the turn registered (`SessionReadTaint.inTurn`),
   * while the loop hands back its own copy. Every save of the turn goes
   * through here, so the taint is stored at the first checkpoint after
   * the read and at the turn's end.
   */
  const withLiveReadTaint = (state: SessionState): SessionState => {
    const live = deps.inference.sessionReadTaint?.liveSession(state.id);
    return live === undefined ? state : withReadTaintFrom(state, live.metadata?.[READ_TAINT_METADATA_KEY]);
  };

  /**
   * A turn that threw saves no state of its own, but a read it ran
   * still taints the session (issue #74): the live taint goes onto the
   * stored row (a row nobody saved yet holds nothing the read gave).
   */
  const keepLiveReadTaint = (sessionId: string): void => {
    const stamp = deps.inference.sessionReadTaint?.liveSession(sessionId)?.metadata?.[READ_TAINT_METADATA_KEY];
    if (stamp === undefined) return;
    const stored = sessionStore.load(sessionId);
    if (stored === null) return;
    const next = withReadTaintFrom(stored, stamp);
    if (next !== stored) sessionStore.save(next);
  };

  /**
   * One completed step's checkpoint (ATO-1109): the transcript so far and
   * the turn's progress, in one row write. Bookkeeping like the mark: a
   * write that fails is logged and the turn goes on.
   */
  const checkpointStep = (session: SessionState, progress: TurnProgress): void => {
    try {
      sessionStore.checkpointTurn(checkpointState(withLiveReadTaint(session), progress.updatedAt), progress);
    } catch (err) {
      logger.warn("could not checkpoint the turn's step", {
        sessionId: session.id,
        stepIndex: progress.lastStepIndex,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  /**
   * ATO-1688: the host is stopping (`serve` told by a quit or a restart):
   * a chat turn cancelled now was cut off, not stopped by a person. Not a
   * durable task's turn (`checkpoint.taskId`): the task runner runs that
   * again by itself, and a Continue on its chat would have nothing to
   * continue (`interruptedChatTurn`). A host that only calls `shutdown`
   * (the TUI, which stops its own turn first) keeps the turn's own end.
   */
  const cutOffByStop = (runOptions: { checkpoint?: { taskId?: string } }): boolean =>
    lifecycle.isStopping?.() === true && runOptions.checkpoint?.taskId === undefined;

  /**
   * ATO-1688: a turn that ends `cancelled` while the host stops was cut
   * off by it, and ends the way the shutdown's stand-in and the boot
   * sweep end one (`INTERRUPTED_TURN_ENDING`): the chat then says its
   * reply was cut off and offers to continue it (ATO-448), rather than
   * reading as a person's Stop. Its transcript so far is kept as the
   * turn wrote it.
   */
  const endedByStop = (
    finished: SessionState,
    cutOff: boolean,
  ): SessionState =>
    finished.status === "cancelled" && cutOff
      ? { ...finished, lastError: INTERRUPTED_TURN_ENDING.lastError ?? null }
      : finished;

  /**
   * End a turn that has no state to save — it threw — on the status it
   * actually ended with: `cancelled` when it had been told to stop (an
   * abort can surface as any error), `failed` with the error otherwise.
   * The transcript stays what it was before the turn (`session`); there
   * is nothing truer to put there. A cancel puts back the `lastError`
   * the session had before the turn, which a shutdown's stand-in may
   * have overwritten meanwhile; one cancelled by the host stopping
   * (ATO-1688) ends as interrupted, as that stand-in says.
   */
  const releaseThrownTurn = (
    session: SessionState,
    err: unknown,
    signal: AbortSignal | undefined,
    cutOff = false,
  ): void => {
    try {
      keepLiveReadTaint(session.id);
    } catch (taintErr) {
      logger.warn("could not store the turn's read taint", {
        sessionId: session.id,
        error: taintErr instanceof Error ? taintErr.message : String(taintErr),
      });
    }
    try {
      sessionStore.releaseTurn(
        session.id,
        signal?.aborted === true
          ? cutOff
            ? INTERRUPTED_TURN_ENDING
            : { status: "cancelled", lastError: session.lastError }
          : {
              status: "failed",
              lastError: err instanceof Error ? err.message : String(err),
            },
      );
    } catch (releaseErr) {
      logger.warn("could not record how a turn ended", {
        sessionId: session.id,
        error:
          releaseErr instanceof Error ? releaseErr.message : String(releaseErr),
      });
    }
  };

  /**
   * The session's fusion team choice for this turn (issue #37). A
   * `director` / `worker` / `reviewer` (issue #71; `"none"`: no review in
   * this chat) a caller names is checked against the team and stamped on
   * the session first; then the stamped director, while the
   * team lists it, leads in the fusion mode. A director whose provider
   * the folder refuses is refused there with the provider refusal every
   * surface already shows. Another mode or no team: no choice, and the
   * turn runs as before.
   */
  const pickTurnTeam = (
    session: SessionState,
    namedDirector: string | undefined,
    namedWorker: string | undefined,
    namedReviewer: string | undefined,
  ): { session: SessionState; choice: SessionTeamChoice | undefined } => {
    const runMode = resolveLlmConfig(getConfig()).runMode;
    const fusion = runMode?.fusion;
    if ((namedDirector !== undefined || namedWorker !== undefined || namedReviewer !== undefined) && fusion?.team === undefined) {
      throw new Error("no fusion team is configured (llm.runMode.fusion.team): a director, worker or reviewer cannot be chosen");
    }
    if (fusion?.team === undefined) return { session, choice: undefined };
    let metadata = session.metadata;
    if (namedDirector !== undefined) {
      const member = teamMemberByRef(fusion, "directors", namedDirector);
      if (member === null) {
        throw new Error(`"${namedDirector}" is not a director of the fusion team (llm.runMode.fusion.team.directors)`);
      }
      metadata = withSessionFusionDirector(metadata, member);
    }
    if (namedWorker !== undefined) {
      const member = teamMemberByRef(fusion, "workers", namedWorker);
      if (member === null) {
        throw new Error(`"${namedWorker}" is not a worker of the fusion team (llm.runMode.fusion.team.workers)`);
      }
      // A worker the caller names that the folder refuses is refused out
      // loud, as a director is, instead of being stamped and then quietly
      // passed over (`resolveSessionWorker`).
      assertProviderAllowed(member.providerId, { constraintsActive: () => false, role: "the fusion worker" });
      metadata = withSessionFusionWorker(metadata, member);
    }
    if (namedReviewer === NO_REVIEWER) {
      metadata = withSessionFusionReviewer(metadata, NO_REVIEWER);
    } else if (namedReviewer === TEAM_PICKS_REVIEWER) {
      // "team": the chat's choice is cleared and the team picks again.
      metadata = withSessionFusionReviewer(metadata, null);
    } else if (namedReviewer !== undefined) {
      const member = teamMemberByRef(fusion, "reviewers", namedReviewer);
      if (member === null) {
        throw new Error(`"${namedReviewer}" is not a reviewer of the fusion team (llm.runMode.fusion.team.reviewers)`);
      }
      // A reviewer receives the worker's changes: one the folder refuses
      // is refused out loud, as a named worker is (issue #71).
      assertProviderAllowed(member.providerId, { constraintsActive: () => false, role: "the fusion reviewer" });
      // Its own read-only shell reads outside a restricted chat's folder (issue #71).
      if (currentProviderPolicy() !== undefined && isCodexCliProvider(resolveLlmConfig(getConfig()), member.providerId)) {
        throw new Error(`"${namedReviewer}" cannot review here: ${cliToolsReviewerWhy(member.providerId)}`);
      }
      metadata = withSessionFusionReviewer(metadata, member);
    }
    const policy = currentProviderPolicy();
    const reachable = deps.inference.teamMemberReachable ??
      ((m: { providerId: string }): boolean => providerRegistry.getProvider(m.providerId) !== undefined);
    const picked = sessionDirectorChoice(metadata, fusion, policy, reachable);
    // Outside the fusion mode a stamp is kept for later, but nothing is
    // picked, said or enforced: the director leads fusion only, so a
    // director the folder refuses does not block a cloud or local turn.
    const choice = runMode?.mode !== "fusion" ? null : picked;
    if (choice === null) {
      // No director leads, but the chat's worker and reviewer still hold
      // for the turn (issue #71): a stamped "none" must stay "none" for
      // the fan-out, as it does for project.plan.
      return {
        session: metadata === session.metadata ? session : { ...session, metadata },
        choice: {
          director: null,
          worker: resolveSessionWorker(metadata, fusion, policy),
          reviewer: resolveSessionReviewer(metadata, fusion, policy),
        },
      };
    }
    assertProviderAllowed(choice.member.providerId, { constraintsActive: () => false, role: "the fusion director" });
    // The only director being the orchestrator leg itself (a team the
    // desktop made from its seats, issue #71) changes nothing for the
    // chat: it leads, unstamped and unsaid, as the leg did before.
    if (choice.reason === "only" && fusion.team.directors.length === 1 && isOrchestratorLeg(choice.member, fusion, resolveLlmConfig(getConfig()))) {
      return {
        session: metadata === session.metadata ? session : { ...session, metadata },
        choice: {
          director: choice.member,
          worker: resolveSessionWorker(metadata, fusion, policy),
          reviewer: resolveSessionReviewer(metadata, fusion, policy),
        },
      };
    }
    if (choice.reason !== "stamped") {
      // Picked here, not by the person: stamped so the session keeps it
      // (a later turn does not re-pick), and said once. A frontend with
      // a picker (the TUI) asks before the first turn instead.
      metadata = withSessionFusionDirector(metadata, choice.member);
      const text = directorPickedNoticeText(choice.member, choice.reason, sessionDirectorOptions(fusion, policy, reachable).length);
      deps.emitEvent?.(session.id, {
        type: "fusion_director_notice", sessionId: session.id, member: choice.member.ref, reason: choice.reason, text,
      });
      logger.info("fusion director picked for the session", { sessionId: session.id, director: choice.member.ref, reason: choice.reason });
    }
    return {
      session: metadata === session.metadata ? session : { ...session, metadata },
      choice: {
        director: choice.member,
        worker: resolveSessionWorker(metadata, fusion, policy),
        reviewer: resolveSessionReviewer(metadata, fusion, policy),
      },
    };
  };

  /**
   * The route a director's turn actually ran on (issue #37): when the
   * director's link fell over and another link answered, that link is the
   * route's main leg (so the next turn's `### route` note tells the model)
   * and the person is told once, instead of the session recording the
   * director as if it had answered.
   */
  const directorFallover = (
    sessionId: string,
    director: TeamMember,
    route: SessionRoute,
    resolved: ReturnType<typeof resolveLlmConfig>,
  ): SessionRoute => {
    const servedBy = fallbackChain.standingOverrideFor(sessionId);
    if (servedBy === null || servedBy === director.providerId) return route;
    const entry = resolved.providers.find((p) => p.id === servedBy);
    const text = `fusion director ${director.ref} did not answer: this turn ran on ${servedBy}`;
    deps.emitEvent?.(sessionId, { type: "fusion_director_notice", sessionId, member: director.ref, reason: "fell-over", text });
    logger.warn("fusion director's link fell over", { sessionId, director: director.ref, servedBy });
    return { ...route, main: { providerId: servedBy, model: entry?.defaultChatModel ?? entry?.model ?? null } };
  };

  const executeTurnInPolicy = async (
    session: SessionState,
    userMessage: string,
    runOptions: {
      maxSteps?: number;
      signal?: AbortSignal;
      providerId?: string;
      /** The pinned cloud provider's model for this turn only (ATO-1148). */
      model?: string;
      taskMaxDurationMs?: number;
      taskMaxCostUsd?: number;
      toolFilter?: (name: string) => boolean;
      officePublicationScope?: import("../../tools/os/office/office-publication.js").OfficePublicationScope;
      /** See `RunTurnOptions.memoryReadOnly` (a `skill eval` run). */
      memoryReadOnly?: boolean;
      toolRole?: ToolRole;
      reasoningEffort?: ReasoningEffort;
      reasoningOverride?: ReasoningEffort;
      maxOutputTokens?: number;
      reasoningBudgetTokens?: number;
      interactive?: boolean;
      /** What the turn's progress marker records beyond the message (ATO-1109). */
      checkpoint?: TurnCheckpointOptions;
      /** Where the turn came in; picks the reply's `### answer-style`. */
      origin?: TurnOrigin;
      userMessageOrigin?: "human" | "runtime";
      requestedByToken?: string;
      /**
       * The reply's surface when the origin cannot tell it: an HTTP
       * extensions client is the desktop app. Wins over `origin`.
       */
      answerChannel?: AnswerChannel;
      /**
       * The client declared whether it can show a question card
       * (`ask_user`, ATO-489). Absent: decided from origin and channel.
       */
      questions?: boolean;
      /**
       * The client declared whether it draws fusion project gates (issue
       * #39): an HTTP `X-Atomic-Project` client, a sidecar host's
       * `capabilities.project`. Read only on the session's first turn;
       * the answer is stamped (`metadata.projectGates`) and kept.
       */
      projectGates?: boolean;
      /**
       * A fusion team director (`"<providerId>:<model>"`, issue #37) to
       * stamp on the session before the turn: the sidecar's and HTTP's
       * `director` field, `run --director`. Must be one the team lists.
       */
      director?: string;
      /** The session's preferred fusion worker, stamped the same way; one of the team's workers. */
      worker?: string;
      /**
       * The session's fusion reviewer (issue #71), stamped the same way:
       * one of the team's reviewers, or `"none"` for no review in this chat.
       */
      reviewer?: string;
    } = {},
  ): Promise<RunTurnResult> => {
    // The session's fusion director (issue #37), before anything reads
    // the run mode: a named member is stamped first, a stamped one the
    // folder refuses is refused here, out loud.
    let teamChoice: SessionTeamChoice | undefined;
    if (readFusionWorkerMeta(session.metadata) === null) {
      const picked = pickTurnTeam(session, runOptions.director, runOptions.worker, runOptions.reviewer);
      session = picked.session;
      teamChoice = picked.choice;
    }
    // A folder's provider constraint can leave only one Fusion leg (issue
    // #33): the turn then runs as a single model without `fusion.delegate`
    // (pinned to the worker leg when only that one is allowed). A worker
    // turn is the fan-out's own and is never degraded here.
    if (readFusionWorkerMeta(session.metadata) === null) {
      const degradation = fusionPolicyDegradation(resolveCurrentRunMode(teamChoice), currentProviderPolicy());
      if (degradation.kind !== "none") {
        logger.info("fusion limited by the folder's provider constraint", {
          sessionId: session.id,
          degradation: degradation.kind,
          folder: currentProviderPolicy()?.key,
        });
        runOptions = {
          ...runOptions,
          toolFilter: withoutFusionDelegate(runOptions.toolFilter),
          ...(degradation.kind === "worker-solo" && runOptions.providerId === undefined
            ? { providerId: degradation.providerId }
            : {}),
        };
      }
    }
    assertKnownProvider(runOptions.providerId, runOptions.model, readFusionWorkerMeta(session.metadata));
    // A fusion worker session is throwaway: no recorder, no trace pin, no
    // memory, and — at the end — no save. The parent session's turn
    // owns the durable record of what the worker did.
    const worker = readFusionWorkerMeta(session.metadata);
    const modelModePolicy = (worker ? turnModelModes.get(worker.parentSessionId) : undefined)
      ?? captureModelModePolicy(resolveLlmConfig(getConfig()), resolveActiveModelName);
    logger.debug("model mode selected for turn", {
      sessionId: session.id,
      ...resolveModelMode(modelModePolicy, runOptions.providerId),
    });
    if (worker) {
      const projectFolder = turnContext.getStore()?.projectFolder ?? projectFolderOf(session);
      return turnContext.run({ sessionId: session.id, projectFolder, ...(runOptions.providerId === undefined ? {} : { pinnedProviderId: runOptions.providerId }) }, async () => {
        const unbindBudgetNotices = deps.inference.budgetNotices?.bind(session.id, worker.parentSessionId);
        // A task tree's worker delegates under its parent's director.
        const releaseTeam = deps.inference.sessionTeam?.borrow(session.id, worker.parentSessionId);
        try {
          // The worker's request is its brief: the operator's words sit
          // in its ORIGINAL REQUEST block, which is what the input guard
          // reads (`requestWords`). A brief without the block carries
          // none, so it is recorded as names only: the orchestrator's
          // words never stand for the user agreeing (ATO-860). The block
          // holds the whole request from the worker's stamp, not the
          // brief's quote: a local brief clips it, and a file named past
          // the clip is still the operator's input.
          turnRequests.set(session.id, workerRequestRecord(userMessage, worker.operatorRequest));
          // The question a yes in that block answers was the parent's.
          const parentReply = turnPreviousReplies?.get(worker.parentSessionId);
          if (parentReply !== undefined) {
            turnPreviousReplies?.set(session.id, parentReply);
          }
          // The browser treats a worker like the turn that fanned it out:
          // a window when someone watches that chat (ATO-959). It browses
          // in tabs of its own (ATO-961).
          const browserScope = {
            sessionId: session.id,
            attended: currentBrowserScope()?.attended ?? false,
            workerOf: worker.parentSessionId,
          };
          return await runInBrowserScope(browserScope, () => loop.runTurn(session, {
            userMessage,
            modelModePolicy,
            ephemeral: true,
            ...buildLoopTurnBudget(runOptions),
          }));
        } finally {
          unbindBudgetNotices?.();
          releaseTeam?.();
          turnRequests.delete(session.id);
          turnPreviousReplies?.delete(session.id);
          // The prompt_captured hook still records the worker's window
          // occupancy under its id; nothing persists it, so drop it.
          traces.clearContextUsage(session.id);
          shellJobs.endSession(session.id);
          SHARED_URL_SEND_SITES.clearSession(session.id);
          // A throwaway worker must not keep its server slot pinned.
          slotManager.release(session.id);
          // Nor its browser tabs (ATO-961).
          endBrowserWorker(session.id);
        }
      });
    }
    // The model router (ATO-483), once per turn and before anything reads
    // the route: a rule's provider goes first in this session's fallback
    // chain for the turn, so every step starts on it and a failure falls
    // over to the next `llm.fallback` link. Off by default; silent under
    // the local run mode, Fusion or a turn that is already pinned. Set
    // every turn (null when nothing routed), so a turn that threw before
    // its `finally` cannot leave its head on the next one.
    const turnRunMode = resolveCurrentRunMode(teamChoice);
    // The director leads only while it makes fusion effective.
    const director = runOptions.providerId === undefined ? turnRunMode.director : undefined;
    const routedProviderId = routeTurnProvider({
      config: getConfig(),
      userMessage,
      workingDir: session.workingDir,
      pinnedProviderId: runOptions.providerId,
      runMode: turnRunMode,
      isRegistered: (id) => providerRegistry.getProvider(id) !== undefined,
      isAllowed: currentPolicyAllows,
      logger,
      sessionId: session.id,
      ...(dailyLimitRefuses === undefined ? {} : { dailyLimitRefuses }),
    });
    // A session's director heads its chain for the turn: every step
    // starts on it and a failure still falls over (not a pin).
    const turnPrimary = routedProviderId ?? director?.providerId;
    if (runOptions.providerId === undefined) {
      fallbackChain.setTurnPrimary(session.id, turnPrimary ?? null);
    }
    // Resolved before the turn runs, from the live config: the model the
    // operator chose for this turn is what the session should remember,
    // not whatever the config says by the time the turn finishes — and
    // deliberately not the fallback chain's emergency substitute either.
    const llmResolved = resolveLlmConfig(getConfig());
    const llmEntry = llmResolved.providers.find(
      (p) => p.id === llmResolved.activeTextProvider,
    );
    // A turn on a project's own cloud model (ATO-1148) ran on that
    // provider and model, not the active one: that is what it records.
    const turnModel = runOptions.providerId !== undefined ? runOptions.model : undefined;
    // A director's turn is per turn too: resuming the session must never
    // write the director into the global config.
    const llmStamp: SessionLlmStamp = turnModel !== undefined
      ? { providerId: runOptions.providerId!, chatModel: turnModel, perTurn: true }
      : director !== undefined
        ? { providerId: director.providerId, chatModel: director.model, perTurn: true }
        : {
          providerId: llmResolved.activeTextProvider,
          chatModel: llmEntry?.defaultChatModel ?? llmEntry?.model ?? null,
        };
    // What this turn is served by, against what the session's previous
    // turn was: a switch of provider, model, run mode or fusion worker —
    // or a fallover still in force — is told to the model once, as
    // `### route`, because the transcript it reads names the old model
    // and repeats the old model's refusals (session-route.ts).
    const configuredRoute = resolveTurnRoute({
      resolved: llmResolved,
      runMode: turnRunMode,
      managedModelId: getConfig().localModels.managed.modelId ?? null,
      ...(runOptions.providerId !== undefined
        ? { pinnedProviderId: runOptions.providerId }
        : {}),
      // Not a stand-in the chain will pass over for the primary: the
      // turn starts on the primary then, and that is what it is told.
      fallbackOverrideId: fallbackChain.standingOverrideFor(session.id),
    });
    const turnRoute = turnModel === undefined
      ? configuredRoute
      : { ...configuredRoute, main: { ...configuredRoute.main, model: turnModel } };
    const previousRoute = readSessionRoute(session.metadata);
    // A Codex director cannot take its own `model: "orchestrator"` tasks
    // (its shell stays on): said once, on the first turn it leads.
    if (director !== undefined && previousRoute?.director !== director.ref && isCodexCliProvider(llmResolved, director.providerId)) {
      deps.emitEvent?.(session.id, {
        type: "fusion_director_notice", sessionId: session.id, member: director.ref,
        reason: "codex-direct-tasks", text: codexDirectorNoticeText(),
      });
    }
    const routeNote =
      previousRoute === null
        ? null
        : renderRouteChangeNote(previousRoute, turnRoute, {
            vision: resolveRouteVision(turnRoute.main.providerId),
          });
    if (routeNote !== null) {
      logger.info("serving route changed since the previous turn", {
        sessionId: session.id,
        from: previousRoute,
        to: turnRoute,
      });
    }
    // The session's trace records the model this turn runs on, not the
    // one in the stored metadata: that is the previous turn's until the
    // turn's save below, so after a switch the log named the old model.
    const recorder = ensureRecorder(session, {
      ...session.metadata,
      [SESSION_LLM_METADATA_KEY]: llmStamp,
      [SESSION_ROUTE_METADATA_KEY]: turnRoute,
    });
    recorder?.noteTurnRoute(turnRoute, runOptions.requestedByToken);
    // Pin this session for the duration of the turn. Without it a burst of
    // new sessions can push this one's recorder out mid-turn, after which
    // `emitAgentLoopEvent`'s `recorders.get(...)?.` silently drops every
    // remaining event of the turn and any tool call whose `pendingCalls`
    // entry went with it is logged with empty args.
    traces.pinSession(session.id);
    const actors: ApprovalActors = {
      sessionId: session.id,
      requestedByToken: runOptions.requestedByToken,
      steeredByTokens: new Set(),
    };
    activeActors.set(session.id, actors);
    return approvalActors.run(actors, () => turnContext.run({ sessionId: session.id, projectFolder: projectFolderOf(session), ...(runOptions.providerId === undefined ? {} : { pinnedProviderId: runOptions.providerId }) }, async () => {
      // Registered before the mark and ended after the turn's end is
      // written, so `shutdown` waiting on it waits for the row to be right.
      const inFlight = turnsInFlight.begin(runOptions.signal);
      // Attribute the abort when it arrives. A person's Stop must not
      // become a quit merely because serve starts closing while the
      // cancelled transport is still unwinding.
      let quitAtAbort = runOptions.signal?.aborted ? cutOffByStop(runOptions) : undefined;
      const recordAbort = (): void => { quitAtAbort = cutOffByStop(runOptions); };
      runOptions.signal?.addEventListener("abort", recordAbort, { once: true });
      const wasCutOff = (): boolean => quitAtAbort ?? cutOffByStop(runOptions);
      // The turn's progress marker: written with the mark, then with the
      // transcript after every completed step (ATO-1109).
      const progress = turnProgressFor(userMessage, runOptions, Date.now());
      markTurnRunning(session.id, progress.initial);
      const closeBudgetNotices = deps.inference.budgetNotices?.begin(session.id);
      // Held whenever the team exists (issue #71); the director only while it leads.
      const releaseTeam = teamChoice !== undefined
        ? deps.inference.sessionTeam?.set(session.id, director !== undefined ? teamChoice : { ...teamChoice, director: null })
        : undefined;
      try {
        turnModelModes.set(session.id, modelModePolicy);
        // Recorded for `fusion.delegate`, which quotes it to the workers.
        const turnRequest = pickOriginalRequest({
          current: userMessage,
          earlierTurns: session.turns,
        });
        if (turnRequest !== undefined) {
          turnRequests.set(session.id, turnRequest);
        }
        // What the user's message answers: the input guard reads its
        // question ("Replace sales.csv?") to scope a plain yes (ATO-860).
        const previousReply = previousReplyText(session.turns);
        if (previousReply !== undefined) {
          turnPreviousReplies?.set(session.id, previousReply);
        }
        const answerChannel = runOptions.answerChannel ?? answerChannelForOrigin(runOptions.origin);
        // `ask_user` only where a person can see and answer the question
        // (ATO-489). The desktop has no question card until ATO-1502, so
        // its turns do not get the tool; remove that hide when it lands.
        const showsQuestions = surfaceShowsQuestions({
          ...(runOptions.origin !== undefined ? { origin: runOptions.origin } : {}),
          ...(answerChannel !== undefined ? { answerChannel } : {}),
          ...(runOptions.questions !== undefined ? { questions: runOptions.questions } : {}),
        });
        // The project flow (issue #39) only where a person can decide its
        // gates, fixed by the session's first surface: its tools and
        // guidance are stable-prefix bytes, so a later turn from another
        // surface keeps what the session started with.
        const projectGates =
          readProjectGatesCapability(session.metadata) ??
          surfaceShowsProjectGates({
            ...(runOptions.origin !== undefined ? { origin: runOptions.origin } : {}),
            ...(answerChannel !== undefined ? { answerChannel } : {}),
            ...(runOptions.projectGates !== undefined ? { projectGates: runOptions.projectGates } : {}),
          });
        if (deps.projectStore !== undefined && readFusionWorkerMeta(session.metadata) === null) {
          session = deps.projectStore.prepareTurn(session, projectGates);
        }
        const baseFilter = withProjectToolVisibility(
          withAskUserVisibility(runOptions.toolFilter, showsQuestions), projectGates,
        );
        const boardAttempt = currentTaskBoardAttempt(session.id, sessionBirthId(session));
        const boardFilter = withBoardCardVisibility(baseFilter, boardAttempt !== undefined);
        const toolFilter = boardAttempt
          ? boardFilter ?? (() => true)
          : baseFilter === undefined && boardFilter !== undefined
            ? promptOnlyToolFilter(boardFilter) : boardFilter;
        // A model that calls the hidden tool anyway gets an answer at
        // once rather than a question nobody can see (ask-user.ts).
        if (!showsQuestions) turnsWithoutQuestions?.add(session.id);
        // An explicit `maxSteps` from a caller (a durable task that pins
        // its own budget, `run --max-steps`) is a *ceiling* that caller
        // chose — honour it as one. Absent that, the config value is the
        // leg length and `agent.task.*` supplies the ceiling, so an
        // ordinary turn runs the task to completion instead of stopping
        // at the first checkpoint.
        // Carry on from what the session persisted, so a reopened thread
        // keeps adding to its own total (ATO-569).
        sessionUsage?.seed(session.id, session.sessionUsage);
        // Who the browser works for: a cron task or a bridge gets no
        // window under `browser.headless: "auto"` (ATO-959).
        const browserScope = {
          sessionId: session.id,
          attended: isAttendedTurn(runOptions.origin, runOptions.interactive),
        };
        const result = await runInBrowserScope(browserScope, () => loop.runTurn(session, {
          userMessage,
          ...(runOptions.userMessageOrigin === "runtime" || runOptions.origin === "scheduler" ||
              runOptions.origin === "fusion" || runOptions.origin === "subagent"
            ? { userMessageOrigin: "runtime" as const } : {}),
          modelModePolicy,
          // The same record the workers' briefs quote, pinned into the
          // orchestrator's own prompt once the packer drops its carrier.
          ...(turnRequest !== undefined
            ? { originalRequest: turnRequest }
            : {}),
          ...(routeNote !== null ? { routeNote } : {}),
          // Read only from the caller's origin: a fusion worker turn has
          // `origin: "fusion"` and gets no block (its reply goes to the
          // orchestrator, not to a person).
          ...(answerChannel !== undefined ? { answerChannel } : {}),
          ...(runOptions.origin === "tui" && runOptions.interactive ? { lspHumanInput: true as const } : {}),
          ...buildLoopTurnBudget({
            ...runOptions,
            ...(toolFilter !== undefined ? { toolFilter } : {}),
          }),
          onStepCheckpoint: (state, step) =>
            checkpointStep(state, progress.atStep(step)),
        }));
        // Stamp the turn's window occupancy so the stored session can
        // restore the TUI's context gauge when it is reopened. A turn
        // that built no prompt (failed before step 1) leaves whatever
        // snapshot the previous turn persisted. The same save also
        // stamps what this turn ran on, so switching back into the
        // session later restores its provider/model (session-llm.ts).
        const usage = traces.readContextUsage(session.id);
        const spend = sessionUsage?.get(session.id);
        const servedRoute = director === undefined ? turnRoute : directorFallover(session.id, director, turnRoute, llmResolved);
        // Issue #118: a plan still held for the plan reviewer reaches the person now.
        const ended = releaseHeldPlanAtTurnEnd(result.session, deps.projectStore);
        const finished: SessionState = endedByStop(withLiveReadTaint({
          ...ended,
          ...(usage === undefined ? {} : { contextUsage: usage }),
          ...(spend === undefined ? {} : { sessionUsage: spend }),
          metadata: {
            ...result.session.metadata,
            [SESSION_LLM_METADATA_KEY]: llmStamp,
            [SESSION_ROUTE_METADATA_KEY]: servedRoute,
            [PROJECT_GATES_METADATA_KEY]: projectGates,
          },
        }), wasCutOff());
        // The turn's end replaces its `running` mark (`beginTurn`).
        sessionStore.finishTurn(finished);
        // A brief, plan or milestone report the turn left for the person.
        deps.onProjectTurnEnd?.(session.id, session.project, finished.project);
        // Name the thread once, from its first prompt, after the first
        // turn that actually answered. Fire-and-forget on purpose: the
        // turn is already saved and already returned, and an unnamed
        // session simply keeps showing its prompt — which is what every
        // session showed before. It must never delay or fail a reply.
        // Not after a budget stop (ATO-1350): the naming call is billed
        // too, and a run that promised to stop at its cap must not make
        // one more paid call. The session stays unnamed until a later
        // turn answers within its budget.
        const turnProvider = resolveModelMode(modelModePolicy, runOptions.providerId ?? turnPrimary ?? turnRoute.main.providerId, runOptions.model);
        const activeProvider = resolveModelMode(captureModelModePolicy(resolveLlmConfig(getConfig()), resolveActiveModelName));
        const sameProvider = sameSideCallProvider(turnProvider, activeProvider);
        // Never for an incognito chat (ATO-586): no list shows its name,
        // and the late title save would write back a row its close deleted.
        if (
          sameProvider && getConfig().agent.nameSessions &&
          !stoppedForMoney(result.stopCause) &&
          !isIncognitoSession(finished) &&
          shouldNameSession(finished)
        ) {
          trackArchiveCall(session.id, nameSession(finished, activeProvider.providerId));
        }
        // Same contract as naming: fire-and-forget, never after a budget stop.
        if (sameProvider && !stoppedForMoney(result.stopCause)) {
          trackArchiveCall(session.id, nextStep.maybeSuggest(finished, runOptions.origin, activeProvider.providerId));
        }
        // Self-learning (ATO-67): same contract, gated on the turn's
        // length, origin and ending inside the reviewer.
        if (deps.experienceReview?.maybeReview(finished, {
          result,
          turnProvider,
          origin: runOptions.origin,
          ...(runOptions.answerChannel !== undefined ? { answerChannel: runOptions.answerChannel } : {}),
          ...(runOptions.memoryReadOnly === true ? { memoryReadOnly: true } : {}),
        })) trackArchiveCall(session.id, deps.experienceReview.whenIdle());
        // `finish` ended the whole session: its kept jobs go with it.
        if (finished.status === "completed") {
          releaseCompletedArchive(finished);
          shellJobs.endSession(session.id);
          SHARED_URL_SEND_SITES.clearSession(session.id);
        }
        return { ...result, session: finished };
      } catch (err) {
        // The loop hands back a state for every ending it can classify —
        // reply, finish, max steps, failed, cancelled — so this is a turn
        // that threw, or whose save did. Its row must not go on saying
        // `running`.
        releaseThrownTurn(session, err, runOptions.signal, wasCutOff());
        throw err;
      } finally {
        runOptions.signal?.removeEventListener("abort", recordAbort);
        closeBudgetNotices?.();
        releaseTeam?.();
        inFlight.end();
        turnModelModes.delete(session.id);
        // The turn is over, however it ended: the shell jobs it started
        // and did not `keep` are stopped here — the one choke point
        // every turn passes through (§"A turn is a task, not a step
        // budget").
        shellJobs.endTurn(session.id);
        traces.clearContextUsage(session.id);
        turnRequests.delete(session.id);
        turnPreviousReplies?.delete(session.id);
        turnsWithoutQuestions?.delete(session.id);
        traces.releaseSession(session.id);
        if (turnPrimary !== undefined && runOptions.providerId === undefined) {
          fallbackChain.setTurnPrimary(session.id, null);
        }
      }
    })).finally(() => {
      if (activeActors.get(session.id) === actors) activeActors.delete(session.id);
    });
  };

  /**
   * Public entry point for mid-turn steering. Deliberately does NOT
   * enqueue: the whole point is to reach the turn that is already
   * running, and going through `turnController` would put the message
   * behind it.
   *
   * One call, one decision. It deliberately does NOT pre-check
   * `turnController.isBusy`: that is a second fact which stops being
   * true at a different moment than "the loop will drain this again"
   * (the loop's final drain happens inside `runTurn`, `busy.delete`
   * later in the controller's `finally`). Guarding on it made this a
   * check-then-act with a real lost-update window — accepted here,
   * never delivered, and resurfacing at step 0 of some later turn under
   * a "while you were working" notice about a turn that had already
   * ended. `push` alone is authoritative: it accepts only while the
   * running turn's window is open, and that window is closed by the
   * same call that performs the final drain.
   */
  const steer = (sessionId: string, text: string, requestedByToken?: string): boolean => {
    if (!steeringInbox.push(sessionId, text)) return false;
    if (requestedByToken) {
      activeActors.get(sessionId)?.steeredByTokens.add(requestedByToken);
      traces.touchRecorder?.(sessionId)?.noteSteer(requestedByToken);
    }
    return true;
  };

  // Goal mode (ATO-451): rounds of ordinary turns until the acceptance
  // list is green. Owned here so every frontend gets it through runTurn.
  const goals = createRuntimeGoalRunner({
    sessionStore,
    llmComplete,
    slotManager,
    resolveTransport: () => resolveActiveLlmSlice().transport,
    logger,
  });

  /**
   * Every turn runs inside its session's provider-policy frame (issue
   * #33): the folder's constraint, or for a fusion worker its parent's
   * stamp. Without the policy dep (narrow test rigs) no frame is set.
   */
  const sessionPolicy = deps.inference.sessionProviderPolicy;
  const inSessionPolicy = <T>(session: SessionState, run: () => Promise<T>): Promise<T> => {
    if (sessionPolicy === undefined) return run();
    try {
      deps.inference.constraintScopeBackfill?.ensure();
    } catch {
      // A store that cannot answer must not stop the turn; startup ran it.
    }
    const worker = readFusionWorkerMeta(session.metadata) !== null;
    const readTaint = deps.inference.sessionReadTaint;
    const body = readTaint === undefined ? run : () => readTaint.inTurn(session, run);
    return runWithProviderPolicy(sessionPolicy.forSession(session), body, {
      role: worker ? "a fusion worker" : "the main model",
      sessionId: session.id,
    });
  };
  const executeTurnWithBoardAttempt = async (
    session: SessionState,
    userMessage: string,
    runOptions: Parameters<typeof executeTurnInPolicy>[2],
    attempt?: TaskBoardAttempt,
    requireBoardAttempt = false,
  ): Promise<RunTurnResult> => {
    const worker = readFusionWorkerMeta(session.metadata);
    if (worker) linkPrivacyVault(session.id, worker.parentSessionId);
    const release = pinPrivacyVault(session.id);
    let closeWriteTurn: (() => void) | undefined;
    try {
      if (!worker && runOptions?.origin !== "fusion" && runOptions?.origin !== "subagent") {
        closeWriteTurn = deps.turnWriteGrants?.begin(session.id, session.workingDir, runOptions?.signal);
      }
      return await withPrivacyShieldTurn(session.id, () =>
        inSessionPolicy(session, () => {
          const run = () => executeTurnInPolicy(session, userMessage, runOptions);
          const boardAttempt = runOptions?.origin === "scheduler" && !worker &&
            !isIncognitoSession(session) ? attempt : undefined;
          const birthId = sessionBirthId(session);
          return withTaskBoardAttempt(boardAttempt, session.id, birthId, async () => {
            if (requireBoardAttempt && currentTaskBoardAttempt(session.id, birthId) === undefined) {
              throw new Error("task board claim is no longer current");
            }
            return deps.experienceReview?.withTurn(session, run) ?? run();
          });
        }));
    } finally {
      closeWriteTurn?.();
      if (worker) unlinkPrivacyVault(session.id);
      release();
    }
  };

  const executeTurn: typeof executeTurnInPolicy = (session, userMessage, runOptions) =>
    executeTurnWithBoardAttempt(session, userMessage, runOptions);

  // ATO-646: every turn, whatever its origin, counted and timed for
  // `/metrics`. Timed from the queue's hand-over, so the wait behind
  // another turn on the same session is not counted as this one's.
  const timeTurn = async (
    sessionId: string,
    origin: TurnOrigin,
    run: () => Promise<RunTurnResult>,
  ): Promise<RunTurnResult> => {
    const metrics = deps.telemetry.metrics;
    if (!metrics) return run();
    const startedAt = Date.now();
    const record = (outcome: string): void =>
      metrics.recordTurn({ sessionId, origin, outcome, durationMs: Date.now() - startedAt });
    try {
      const result = await run();
      record(result.reason);
      return result;
    } catch (error) {
      record("error");
      throw error;
    }
  };

  const runTurnInPolicy = async (
    session: SessionState,
    userMessage: string,
    runOptions: {
      maxSteps?: number;
      signal?: AbortSignal;
      eventHook?: TurnEventHook;
      origin?: TurnOrigin;
      userMessageOrigin?: "human" | "runtime";
      requestedByToken?: string;
      requirePublicSession?: boolean;
      /** Host-owned, narrowing check against the fresh public session after the FIFO grants ownership. */
      admitPublicSession?: (fresh: SessionState) => boolean;
      providerId?: string;
      /** See `executeTurn`'s `model`. */
      model?: string;
      taskMaxDurationMs?: number;
      taskMaxCostUsd?: number;
      boardAttempt?: TaskBoardAttempt;
      requireBoardAttempt?: boolean;
      toolFilter?: (name: string) => boolean;
      officePublicationScope?: import("../../tools/os/office/office-publication.js").OfficePublicationScope;
      /** See `RunTurnOptions.memoryReadOnly` (a `skill eval` run). */
      memoryReadOnly?: boolean;
      toolRole?: ToolRole;
      reasoningEffort?: ReasoningEffort;
      reasoningOverride?: ReasoningEffort;
      maxOutputTokens?: number;
      reasoningBudgetTokens?: number;
      interactive?: boolean;
      checkpoint?: TurnCheckpointOptions;
      goal?: GoalSpec;
      onGoalProgress?: (goal: GoalState) => void;
      /** See `executeTurn`'s `answerChannel`. */
      answerChannel?: AnswerChannel;
      /** ATO-42: see the runtime contract's `project`. */
      project?: SessionProject | null;
      /** See `executeTurn`'s `questions`. */
      questions?: boolean;
      /** See `executeTurn`'s `projectGates`. */
      projectGates?: boolean;
      /** See `executeTurn`'s `director`. */
      director?: string;
      /** See `executeTurn`'s `worker`. */
      worker?: string;
      /** See `executeTurn`'s `reviewer`. */
      reviewer?: string;
    } = {},
  ): Promise<RunTurnResult> => {
    if (runOptions.goal !== undefined) {
      const { goal, onGoalProgress, ...turnOptions } = runOptions;
      return goals.run(
        session,
        userMessage,
        {
          goal,
          ...(runOptions.signal ? { signal: runOptions.signal } : {}),
          ...(runOptions.taskMaxDurationMs === undefined ? {} : { taskMaxDurationMs: runOptions.taskMaxDurationMs }),
          ...(runOptions.taskMaxCostUsd === undefined ? {} : { taskMaxCostUsd: runOptions.taskMaxCostUsd }),
          ...(onGoalProgress ? { onGoalProgress } : {}),
        },
        // Each round is an ordinary turn: queued, approved and saved alike.
        (roundSession, message, remainingMs, remainingUsd, messageOrigin) =>
          runTurn(roundSession, message, {
            ...turnOptions,
            ...(messageOrigin ? { userMessageOrigin: messageOrigin } : {}),
            ...(remainingMs === undefined ? {} : { taskMaxDurationMs: remainingMs }),
            ...(remainingUsd === undefined ? {} : { taskMaxCostUsd: remainingUsd }),
          }),
      );
    }
    // Before the queue, so a bad pin rejects now rather than after
    // waiting behind whatever is running on the session.
    assertKnownProvider(runOptions.providerId, runOptions.model, readFusionWorkerMeta(session.metadata));
    const origin = runOptions.origin ?? "cli";
    // A remote chat sends the reply (and progress) off this machine: in a
    // constrained folder it needs "channels" in allowedEgress (issue #33).
    // Refused here, before the queue and the model.
    if (CHAT_CHANNEL_ORIGINS.has(origin) && sessionPolicy !== undefined) {
      const policy = sessionPolicy.effectivePolicyForSession(session);
      if (policy !== undefined && !policy.allowsEgress("channels")) throw new ChannelRestrictedError(policy.key);
    }
    // ATO-2519: why a scheduled turn woke, for /health's busyTurnOrigins.
    const wakeReason = origin === "scheduler" ? wakeReasonSource(session.metadata) : undefined;
    const submission = {
      sessionId: session.id,
      origin,
      ...(wakeReason ? { wakeReason } : {}),
      // Re-read the freshest stored session when the queue hands over
      // the lock, not when the caller enqueued: between those moments a
      // turn from another origin (scheduler, HTTP, a TUI thread the
      // operator backgrounded) can finish and save, and running on the
      // caller's snapshot would make whichever turn saves last clobber
      // the other's transcript. This is the contract's own rule — never
      // hold a stale `SessionState` between enqueue and run; re-read
      // inside the queued callback (§"Concurrency contract"). A session
      // the store cannot answer for (never persisted, or deleted while
      // parked) falls back to the caller's copy, the pre-existing
      // behaviour.
      run: () =>
        timeTurn(session.id, origin, () => {
          const fresh = runOptions.requirePublicSession === true || runOptions.admitPublicSession !== undefined
            ? sessionStore.loadHeadlessResume?.(session.id)
            : sessionStore.load(session.id) ?? session;
          if (fresh === null || fresh === undefined || runOptions.admitPublicSession?.(fresh) === false) throw new Error("chat unavailable");
          // ATO-42: on the copy the turn runs and saves, never before the lock.
          applySessionProject(fresh, runOptions.project);
          const { boardAttempt, requireBoardAttempt, admitPublicSession: _admitPublicSession, ...turnOptions } = runOptions;
          return executeTurnWithBoardAttempt(fresh, userMessage, turnOptions, boardAttempt, requireBoardAttempt);
        }),
      ...(runOptions.eventHook ? { eventHook: runOptions.eventHook } : {}),
      ...(runOptions.signal ? { signal: runOptions.signal } : {}),
    } as const;

    // Product analytics: count only human-originated turns. Scheduler-
    // driven turns (durable tasks, cron, webhook ingress) are excluded
    // — they are not "a person sending a message". We measure the turn's
    // wall-clock duration (`latency_ms`) plus non-content shape metrics
    // (`step_count`, `outcome`), and emit whether the turn resolves or
    // throws — a failed/aborted turn is still a real "message sent"
    // attempt. On throw we have no result, so only `outcome: "failed"`
    // is known. `captureMessageSent` no-ops when analytics is disabled
    // and also fires the one-time `first_message_sent`.
    // A fusion worker turn is excluded for the same reason: it is the
    // orchestrator fanning out, not a person; the parent session's turn
    // is the one `message_sent` and the meter already count. A subagent
    // worker turn is the same kind of turn (ATO-1669).
    if (origin === "scheduler" || origin === "fusion" || origin === "subagent") {
      return turnController.enqueue(submission);
    }
    const startedAt = Date.now();
    // The provider the turn is meant for: its pin, else the active one.
    // Completions served by another link (a fallover) are counted.
    const intendedProviderId = runOptions.providerId ?? providerRegistry.activeText.id;
    // ATO-277: provider, model and engine name the link that actually
    // served the turn, read from the meter at settlement. Read at the end
    // rather than the start, because a fallback only shows up once a
    // completion has landed; a turn that served nothing reports the
    // provider it was meant for.
    const servedContext = (snapshot: TurnUsageSnapshot) => {
      const { servedProviderId, ...usage } = snapshot;
      const providerId = servedProviderId ?? intendedProviderId;
      const provider = providerRegistry.getProvider(providerId) ?? providerRegistry.activeText;
      const localEngine = resolveTurnLocalEngine(getConfig(), provider.id);
      return {
        provider: provider.name,
        model:
          runOptions.model !== undefined && provider.id === runOptions.providerId
            ? runOptions.model
            : resolveActiveModelName(provider.id),
        ...(localEngine ? { localEngine } : {}),
        ...usage,
      };
    };
    // The meter's bucket is opened and closed inside the lock: a turn
    // queued behind a running one on the same session must not reset
    // the running turn's bucket (and with it the fusion turn budget's
    // baseline) when it is submitted. `undefined` while the turn never
    // ran (cancelled in the queue): it then reports no usage.
    let snapshot: TurnUsageSnapshot | undefined;
    const metered = {
      ...submission,
      run: async () => {
        turnUsageMeter.begin(session.id, intendedProviderId);
        try {
          return await submission.run();
        } finally {
          // One snapshot only: snapshot() empties the turn's bucket, so
          // the analytics event and the caller's usage both read from it.
          snapshot = turnUsageMeter.snapshot(session.id);
        }
      },
    };
    try {
      const result = await turnController.enqueue(metered);
      const context = servedContext(snapshot ?? {});
      captureMessageSent(observability.getAnalytics(), analyticsStateStore, {
        ...context,
        latencyMs: Date.now() - startedAt,
        stepCount: result.stepCount,
        outcome: result.reason,
      });
      // The same totals reach the caller, e.g. the OpenAI-compatible
      // endpoint's `usage` (ATO-276).
      return context.promptTokens !== undefined && context.completionTokens !== undefined
        ? {
            ...result,
            usage: {
              promptTokens: context.promptTokens,
              completionTokens: context.completionTokens,
              ...(context.generation ? { generation: context.generation } : {}),
            },
          }
        : result;
    } catch (error) {
      captureMessageSent(observability.getAnalytics(), analyticsStateStore, {
        ...servedContext(snapshot ?? {}),
        latencyMs: Date.now() - startedAt,
        outcome: "failed",
      });
      throw error;
    }
  };

  // The goal judge and the rounds' side calls run here, outside any
  // single turn: they get the session's frame too.
  const runTurn: typeof runTurnInPolicy = (session, userMessage, runOptions) =>
    inSessionPolicy(session, () => runTurnInPolicy(session, userMessage, runOptions));

  /** Human operations share the session FIFO and have no model turn or transcript checkpoint. */
  const runHumanOperation = <T>(session: SessionState, signal: AbortSignal, run: (fresh: SessionState) => Promise<T>): Promise<T> =>
    turnController.enqueue({ sessionId: session.id, origin: "tui", signal, run: async () => {
      signal.throwIfAborted();
      if (lifecycle.isShutdown() || lifecycle.isStopping?.()) throw Error("Runtime is stopping.");
      const stored = sessionStore.load(session.id);
      const deferred = stored === null && deps.sessions.ownsDeferredSession?.(session) === true && sessionStore.canAcceptSessionBirth?.(session) === true;
      const fresh = stored ?? (deferred ? session : null);
      if (!fresh || sessionBirthId(fresh) !== sessionBirthId(session) || readFusionWorkerMeta(fresh.metadata) !== null || fresh.metadata?.guest === true) throw Error("Choose an ordinary owning session and retry.");
      const inFlight = turnsInFlight.begin(signal);
      let claimed = false;
      let closeWriteTurn: (() => void) | undefined;
      let restoreGrants: (() => void) | undefined;
      try {
        if (!deferred) {
          if (!sessionStore.beginTurn(fresh.id)) throw Error("Session turn could not be acquired; ask the human to retry when it is available.");
          claimed = true;
        }
        restoreGrants = deps.scenarioApprovals?.isolateSessionGrants(fresh.id);
        closeWriteTurn = deps.turnWriteGrants?.begin(fresh.id, fresh.workingDir, signal);
        return await inSessionPolicy(fresh, () => approvalActors.run({ sessionId: fresh.id, requestedByToken: undefined, steeredByTokens: new Set() },
          () => turnContext.run({ sessionId: fresh.id, projectFolder: projectFolderOf(fresh) }, () => run(fresh))));
      } finally {
        try {
          try { closeWriteTurn?.(); }
          finally {
            restoreGrants?.();
            if (claimed) sessionStore.releaseTurn(fresh.id, { status: fresh.status, lastError: fresh.lastError });
          }
        }
        finally { inFlight.end(); }
      }
    } });

  const runScenario = async (session: SessionState, command: string, ui: ScenarioPresentation, signal: AbortSignal): Promise<ScenarioCommandResult> => {
    if (getConfig().browser.scenarios?.enabled !== true) return { ok: false, text: SCENARIO_DISABLED };
    return runHumanOperation(session, signal, fresh => runInBrowserScope({ sessionId: fresh.id, attended: true }, async () => {
      if (!deps.scenarioConsumer) throw Error("Scenario consumer is unavailable; ask the human to restart.");
      try { return await deps.scenarioConsumer.execute(command,
        { sessionId: fresh.id, workingDir: fresh.workingDir, stepIndex: 0, signal, incognito: isIncognitoSession(fresh) }, ui, sessionBirthId(fresh)); }
      finally { keepLiveReadTaint(fresh.id); }
    }));
  };

  const mediaTextEnabled = () => config.tools?.mediaText?.enabled === true && getConfig().tools?.mediaText?.enabled === true;
  const mediaTextDisabled = () => mediaTextUnavailable("unknown command: /media-text");
  const runMediaText = async (session: SessionState, path: string, signal: AbortSignal, languages?: string, engine?: "vision") => {
    if (!mediaTextEnabled()) return mediaTextDisabled();
    return runHumanOperation(session, signal, async fresh => {
      if (!mediaTextEnabled()) return mediaTextDisabled();
      if (!deps.mediaTextConsumer) return mediaTextUnavailable("Trascrizione indisponibile: riavvia l'agente e riprova.");
      const result = await deps.mediaTextConsumer().execute(path, {
        sessionId: fresh.id, workingDir: fresh.workingDir, stepIndex: 0, signal, incognito: isIncognitoSession(fresh),
      }, languages, ...(engine ? [engine] as const : []));
      signal.throwIfAborted();
      return result;
    });
  };
  return { executeTurn, steer, runTurn, runScenario, runMediaText, controlGoal: goals.control };
}

/**
 * Origins whose reply and progress go to a remote chat (issue #33): the
 * primaries and every catalog adapter (ATO-1169). In a constrained folder
 * their turns need "channels" in `allowedEgress`.
 */
const CHAT_CHANNEL_ORIGINS: ReadonlySet<TurnOrigin> = new Set<TurnOrigin>([
  "telegram", "discord", "signal", "slack", "imessage", "matrix", "googlechat", "msteams",
]);

/**
 * Whether a turn ended because money ran out: its own budget, or the
 * provider account's credit (ATO-1350). No further paid side call
 * (the session namer) follows such a turn.
 */
export function stoppedForMoney(stopCause: RunTurnResult["stopCause"]): boolean {
  return stopCause === "cost_ceiling" || stopCause === "credit_exhausted" || stopCause === "turn_budget";
}

/**
 * Which engine serves a turn on `providerId`, for `message_sent`'s
 * `local_engine`; undefined for a cloud provider. The managed engine only
 * answers for the synthesized `local-llama` entry in managed mode; any
 * other llama-server entry, or external mode, is a server the operator
 * runs. A fixed word, never a URL.
 */
export function resolveTurnLocalEngine(config: AtomicAgentConfig, providerId: string): LocalEngine | undefined {
  if (!providerIdIsLlamaServer(resolveLlmConfig(config), providerId)) return undefined;
  if (providerId !== "local-llama" || config.localModels.mode !== "managed") return "external";
  return config.localModels.managed.engine === "llama-server" ? "llama-server" : "atomic-core";
}

/**
 * Issue #118: open the plan gate on a draft the turn left held for the
 * plan reviewer (`releaseHeldPlan`), through the folder's store when the
 * project lives there; a store that refuses leaves the session as it was.
 */
function releaseHeldPlanAtTurnEnd(session: SessionState, store: RuntimeTurnDependencies["projectStore"]): SessionState {
  if (releaseHeldPlan(session.project) === undefined) return session;
  if (store === undefined) return withProject(session, releaseHeldPlan(session.project)!);
  const base = store.load(session);
  const released = releaseHeldPlan(base.project);
  if (released === undefined) return base;
  const written = store.commit(base, released);
  return written.ok ? written.session : base;
}
