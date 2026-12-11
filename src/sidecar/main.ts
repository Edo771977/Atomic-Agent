#!/usr/bin/env node
import type { ProviderRestriction } from "../llm/provider-policy.js";
import { isAbsolute, resolve } from "node:path";
import { isDirectEntry } from "./direct-entry.js";

import { approvalRequestPayload, resolveApprovalResponse } from "./approval-payload.js";
import { SidecarRequestError } from "./request-error.js";
import { maskSecrets } from "../error-reporting/secret-detector.js";
import { runtimeKnownSecrets } from "../runtime/runtime-known-secrets.js";
import { appCallArgs, registerAppUiRoute } from "./app-ui-route.js";
import { MessageRouter } from "./message-router.js";
import { StdioProtocol } from "./stdio-protocol.js";
import { TurnCancelScope } from "./turn-cancel-scope.js";
import { getConfig } from "../config/index.js";
import { checkLlamaServer } from "../llm/llama-server-health.js";
import { activeTextProviderIsLlamaServer } from "../llm/provider/registry/active-text-provider.js";
import { resolveLlmConfig } from "../llm/provider/registry/provider-registry.js";
import { createAgentRuntime } from "../runtime/bootstrap.js";
import { compactionInstructionsError } from "../runtime/compaction-instructions.js";
import { installTransportDeadlines } from "../llm/transport-deadlines.js";
import type { AgentRuntime } from "../runtime/bootstrap.js";
import type { AgentLoopEvent } from "../agent/agent-contract.js";
import type {
  ApprovalResponsePayload,
  CancelPayload,
  GetSessionPayload,
  CompactSessionPayload,
  SendMessagePayload,
  SteerMessagePayload,
  SkillInstallPayload,
  SkillUninstallPayload,
  StartSessionPayload,
  GetProjectPayload,
  ProjectDecisionPayload,
  ProjectBacklogDecisionPayload,
  ProjectBacklogDecisionResult,
  ProjectDecisionResult,
  ListProjectsResult,
  ForgetProjectPayload,
  ForgetProjectResult,
  ResumeProjectPayload,
  ResumeProjectResult,
  GetProjectProblemPayload,
  GetProjectProblemResult,
} from "./sidecar-events.js";
import { listedProjectFolder, listProjectRows, resumeProjectChat } from "../cli/projects-command.js";
import { forgetProjectFolder } from "../session/project-registry.js";
import { openProject } from "../session/project-store.js";
import { stateDirProjectRecords } from "../session/project-decisions.js";
import { projectStoreForStateDir } from "../session/session-project-store.js";
import { withProjectGateEvidence, type ProjectGateView } from "../session/project-gate-view.js";
import { parseProjectDecision } from "../session/project-decision-parse.js";
import { parseBacklogDecision } from "../session/project-backlog.js";
import { projectContinueMessage } from "../session/project-continue.js";
import type { SessionState } from "../session/index.js";
import { sessionIdError } from "../session/session-id.js";
import { installLocalSkill, scanApprovalFromIds, uninstallSkill } from "../skills/index.js";
import { getAppVersion } from "../version.js";
import { currentLocalModelConfigured } from "../runtime/constraint-refusal.js";
import { sessionFailedPayload } from "./session-failed-payload.js";
import { turnBudgetStopLine } from "../llm/reliability/turn-budget-error.js";
import type { CompressedToolResult } from "../compressor/result-compressor.js";
import { canvasRecordOf } from "../tools/canvas/index.js";

interface ActiveSession {
  session: SessionState;
  runtime: AgentRuntime;
  /** Fresh signal per cancel, so a turn after a cancel can run (ATO-1645). */
  cancelScope: TurnCancelScope;
  eventSink: (event: AgentLoopEvent) => void;
  /**
   * Issue #39: the host declared `capabilities.project` on
   * `start_session` (it draws the project card), so the session runs the
   * project flow. False until the desktop card ships.
   */
  projectGates: boolean;
}

/**
 * Sidecar entry. Each process hosts exactly one active session at a time
 * (start_session builds or replaces it). All events (approval, logs,
 * metrics, step updates) travel over NDJSON on stdout.
 */
export async function bootstrapSidecar(): Promise<{
  protocol: StdioProtocol;
  router: MessageRouter;
  shutdown: () => Promise<void>;
}> {
  const config = getConfig();
  const protocol = new StdioProtocol({
    input: process.stdin,
    output: process.stdout,
    onParseError: () => {
      protocol.emitEvent("error", {
        message: "Invalid NDJSON request.",
        code: "parse_error",
      });
    },
  });
  const router = new MessageRouter(protocol);

  let active: ActiveSession | null = null;

  const disposeActive = async (): Promise<void> => {
    if (!active) return;
    active.cancelScope.dispose();
    try {
      await active.runtime.shutdown();
    } catch {
      // already shut down
    }
    active = null;
  };

  const forwardAgentEvent =
    (sessionId: string): ((event: AgentLoopEvent) => void) =>
    (event) => {
      switch (event.type) {
        case "budget_notice":
          if (event.sessionId === sessionId) protocol.emitEvent("budget_notice", event);
          break;
        case "fusion_director_notice":
          if (event.sessionId === sessionId) protocol.emitEvent("fusion_director_notice", event);
          break;
        case "project_gate":
          // Issue #39: the whole view for the desktop's project card.
          if (event.sessionId === sessionId) protocol.emitEvent("project_gate", { sessionId, view: event.view });
          break;
        case "compaction_started":
        case "compaction_progress":
        case "compaction_completed":
        case "compaction_failed":
          protocol.emitEvent(event.type, event);
          break;
        case "step_started":
          protocol.emitEvent("step_started", {
            sessionId,
            stepIndex: event.stepIndex,
          });
          break;
        case "step_finished":
          protocol.emitEvent("step_finished", {
            sessionId,
            stepIndex: event.stepIndex,
            tokensUsed: 0,
            durationMs: event.durationMs,
          });
          break;
        case "llm_event": {
          const inner = event.event;
          if (inner.type === "tool_call_parsed") {
            protocol.emitEvent("tool_call_started", {
              sessionId,
              stepIndex: -1,
              tool: inner.call.tool,
              args: appCallArgs(inner.call.tool, inner.call.args, text => maskSecrets(text, runtimeKnownSecrets(getConfig()))),
              ...(inner.batchSize > 1
                ? {
                    batchIndex: inner.batchIndex,
                    batchSize: inner.batchSize,
                  }
                : {}),
            });
          } else if (inner.type === "tool_call_executed") {
            protocol.emitEvent("tool_call_result", {
              sessionId,
              stepIndex: -1,
              tool: inner.result.tool,
              status: inner.result.status,
              summary: inner.result.summary,
              truncated: inner.result.truncated,
              // ATO-1137: the canvas an ok `canvas.render` wrote.
              ...canvasPayload(inner.result),
              // ATO-1145: approval records, auto-approvals included.
              ...(inner.result.approvals !== undefined &&
              inner.result.approvals.length > 0
                ? { approvals: inner.result.approvals }
                : {}),
              ...(inner.batchSize > 1
                ? {
                    batchIndex: inner.batchIndex,
                    batchSize: inner.batchSize,
                  }
                : {}),
            });
          } else if (inner.type === "assistant_reply") {
            protocol.emitEvent("assistant_reply", {
              sessionId,
              text: inner.text,
              ...(inner.attachments !== undefined &&
              inner.attachments.length > 0
                ? { attachments: inner.attachments }
                : {}),
              ...(inner.progressNote === true ? { progressNote: true } : {}),
            });
          } else if (inner.type === "assistant_delta") {
            protocol.emitEvent("assistant_delta", {
              sessionId,
              text: inner.text,
            });
          } else if (inner.type === "reasoning_delta") {
            protocol.emitEvent("reasoning_delta", {
              sessionId,
              stepIndex: inner.stepIndex,
              text: inner.text,
            });
          } else if (inner.type === "plan_updated") {
            // ATO-486: the whole live checklist; `items: []` clears it.
            protocol.emitEvent("plan_updated", {
              sessionId,
              stepIndex: inner.stepIndex,
              plan: inner.plan,
            });
          } else if (inner.type === "step_error") {
            protocol.emitEvent("error", {
              message: "The step failed.",
              code: `step_error:${inner.category}`,
            });
          }
          break;
        }
        case "user_message":
          protocol.emitEvent("user_message", {
            sessionId,
            text: event.text,
          });
          break;
        case "steer_applied":
          protocol.emitEvent("steer_applied", {
            sessionId,
            text: event.text,
            stepIndex: event.stepIndex,
          });
          break;
        case "turn_started":
          protocol.emitEvent("turn_started", {
            sessionId,
            turnIndex: event.turnIndex,
          });
          break;
        case "turn_finished":
          protocol.emitEvent("turn_finished", {
            sessionId,
            turnIndex: event.turnIndex,
            reason: event.reason,
            stepCount: event.stepCount,
            durationMs: event.durationMs,
            ...(event.budget !== undefined
              ? { budget: { ...event.budget, text: turnBudgetStopLine(event.budget.spentUsd, event.budget.capUsd) } }
              : {}),
          });
          break;
        case "loop_completed":
          if (event.reason === "finish" || event.reason === "max_steps") {
            protocol.emitEvent("session_completed", {
              sessionId,
              reason: event.reason,
            });
          }
          break;
        case "loop_failed":
          protocol.emitEvent(
            "session_failed",
            sessionFailedPayload(sessionId, event.error, event.category, {
              localModelConfigured: currentLocalModelConfigured(),
            }),
          );
          break;
      }
    };

  const buildRuntime = async (workingDir: string): Promise<AgentRuntime> => {
    return createAgentRuntime({
      workingDir,
      approvalLevel: config.agent.approvalLevel,
      traceDefault: false,
      handlers: {
        onAgentEvent: (event) => {
          // `active` is mutated after session creation — the indirection
          // lets us bind the sessionId-aware forwarder without rebuilding
          // the runtime for every new session.
          active?.eventSink(event);
        },
        onApprovalRequest: (request) => {
          // All the fields a host needs to offer "in this chat" and
          // "always", not only the prompt text (ATO-1270).
          protocol.emitEvent(
            "approval_request",
            approvalRequestPayload(request, active?.runtime.approvals),
          );
        },
        onSkillRegistryChange: (entries) => {
          protocol.emitEvent("skill_registry_updated", {
            installed: entries.map((e) => ({ name: e.name, source: e.source })),
          });
        },
        logSinks: [
          (record) => {
            protocol.emitEvent("log", {
              level: record.level,
              message: record.message,
              context: record.context,
            });
          },
        ],
        metricSinks: [
          (sample) => {
            protocol.emitEvent("metric", {
              name: sample.name,
              value: sample.value,
              tags: sample.tags,
            });
          },
        ],
      },
    });
  };

  if (config.tools.apps?.enabled === true) registerAppUiRoute(router, () => active);
  router.register("ping", () => ({
    ok: true,
    llamaUrl: config.localModels.url,
    stateDir: config.paths.stateDir,
    version: getAppVersion(),
  }));

  router.registerObjectPayload<StartSessionPayload, { sessionId: string }>(
    "start_session",
    async (request) => {
      await disposeActive();
      const workingDir = resolve(request.payload.workingDir);
      const runtime = await buildRuntime(workingDir);
      // Status probe for the desktop shell — one attempt; the retry
      // ladder only delayed the `llm_unavailable` event by 15.5 s.
      //
      // Only when the local backend is the route (issue #112). Config is
      // re-read rather than closed over: the shell can rewrite it
      // between sessions, and `llm_unavailable` about a llama-server the
      // session never talks to is a failure report for a healthy run.
      if (activeTextProviderIsLlamaServer(resolveLlmConfig(getConfig()))) {
        const health = await checkLlamaServer({ retries: 0 });
        if (!health.reachable) {
          const hint =
            config.localModels.mode === "managed"
              ? "run atomic-agent models start"
              : "check localModels.url";
          protocol.emitEvent("llm_unavailable", {
            url: config.localModels.url,
            error: health.error,
            mode: config.localModels.mode,
            hint,
          });
        }
      }
      const session = runtime.createSession({
        ...(request.payload.metadata
          ? { metadata: request.payload.metadata }
          : {}),
      });
      active = {
        runtime,
        session,
        cancelScope: new TurnCancelScope(),
        eventSink: forwardAgentEvent(session.id),
        projectGates: request.payload.capabilities?.project === true,
      };
      protocol.emitEvent("session_started", {
        sessionId: session.id,
        workingDir,
      });
      return { sessionId: session.id };
    },
  );

  router.registerObjectPayload<
    SendMessagePayload,
    { reason: string; turnCount: number; stepCount: number }
  >("send_message", async (request) => {
    if (!active) throw new SidecarRequestError("invalid_request");
    if (active.session.id !== request.payload.sessionId) {
      throw new SidecarRequestError("session_mismatch");
    }
    const { runtime } = active;
    const sessionId = request.payload.sessionId;
    // Taken once, at arrival: a `cancel` aborts this signal and arms a
    // new one for later messages (ATO-1645).
    const signal = active.cancelScope.signal;
    // Route through the per-session turn controller so two rapid
    // `send_message` requests on the same NDJSON stream serialise
    // FIFO. Re-reading `active.session` inside the run callback is
    // load-bearing: when the second message starts, the first turn
    // has already mutated `active.session`, and the queued body
    // must pick up that updated state instead of the stale value
    // captured at request-handler entry.
    // Captured now: a `cancel` aborts this signal and installs a fresh
    // controller, so this turn (running or still queued) stops while a
    // message sent after the cancel runs normally.
    const result = await runtime.turnController.enqueue({
      sessionId,
      origin: "sidecar",
      signal,
      run: async () => {
        if (!active || active.session.id !== sessionId) {
          throw new SidecarRequestError("session_busy");
        }
        const { maxSteps, director, worker, reviewer } = request.payload;
        const latest = runtime.sessionStore.load(sessionId) ?? active.session;
        return runtime.executeTurn(latest, request.payload.text, {
          // Only a client-supplied `maxSteps` becomes a ceiling. Filling
          // in `agent.maxSteps` (the leg length) made every task stop at
          // the first leg instead of running to `agent.task.maxSteps`.
          // `typeof` rather than `=== undefined`: a JSON client may send
          // `null`, which the old `??` also treated as "not given".
          ...(typeof maxSteps === "number" ? { maxSteps } : {}),
          // Issue #37: stamped on the session inside this already-locked
          // turn; `executeTurn` checks it against the team.
          ...(typeof director === "string" ? { director } : {}),
          ...(typeof worker === "string" ? { worker } : {}),
          ...(typeof reviewer === "string" ? { reviewer } : {}),
          signal,
          // The desktop app: picks the reply's `### answer-style`.
          origin: "sidecar",
          ...(request.payload.userMessageOrigin === "runtime" ? { userMessageOrigin: "runtime" } : {}),
          // Issue #39: stamped on the session's first turn, kept after.
          projectGates: active.projectGates,
          // A person reads this chat and answers `approval_request`s, so
          // a local model that runs out of memory is restarted with a
          // smaller window only after they say yes (ATO-334, ATO-1290).
          interactive: true,
        });
      },
    });
    active = { ...active, session: result.session };
    // A steer that arrived too late to be drained must not vanish. The
    // sidecar has no queue of its own, so surface it to the host, which
    // can decide to re-send it as a normal message.
    for (const text of result.undelivered ?? []) {
      protocol.emitEvent("steer_undelivered", { sessionId, text });
    }
    return {
      reason: result.reason,
      turnCount: result.session.turnCount,
      stepCount: result.session.stepCount,
    };
  });

  router.registerObjectPayload<ApprovalResponsePayload, { resolved: boolean }>(
    "approval_response",
    (request) => {
      if (!active) return { resolved: false };
      const resolved = resolveApprovalResponse(
        request.payload,
        active.runtime.approvals,
      );
      return { resolved };
    },
  );

  router.registerObjectPayload<SteerMessagePayload, { steered: boolean }>(
    "steer_message",
    (request) => {
      const { sessionId, text } = request.payload;
      if (!active || active.session.id !== sessionId) return { steered: false };
      // Deliberately NOT routed through `turnController.enqueue`: the
      // point of steering is to reach the turn that already holds the
      // session lock, and enqueueing would put it behind that turn.
      // `runtime.steer` returns false when nothing is running, which is
      // the host's cue to call `send_message` instead.
      return { steered: active.runtime.steer(sessionId, text) };
    },
  );

  router.registerObjectPayload<CancelPayload, { cancelled: boolean }>(
    "cancel",
    (request) => {
      if (!active) return { cancelled: false };
      const compacting = active.runtime.cancelSessionCompaction(request.payload.sessionId);
      if (active.session.id !== request.payload.sessionId) return { cancelled: compacting };
      active.cancelScope.cancel();
      return { cancelled: true };
    },
  );

  router.registerObjectPayload<CompactSessionPayload, Awaited<ReturnType<AgentRuntime["compactSession"]>>>("compact_session", async (request) => {
    const id = requireSessionId(request.payload.sessionId);
    if (!active) throw new SidecarRequestError("invalid_request");
    const { instructions } = request.payload;
    const invalid = compactionInstructionsError(instructions);
    if (invalid) throw new SidecarRequestError("invalid_params");
    return active.runtime.compactSession(id, typeof instructions === "string" ? { instructions } : {});
  });
  router.registerObjectPayload<GetSessionPayload, ReturnType<AgentRuntime["getSessionCompaction"]>>("get_compaction", (request) => {
    const id = requireSessionId(request.payload.sessionId);
    if (!active) throw new SidecarRequestError("invalid_request");
    return active.runtime.getSessionCompaction(id);
  });

  router.registerObjectPayload<GetSessionPayload, SessionState | null>(
    "get_session",
    (request) => {
      requireSessionId(request.payload.sessionId);
      if (active?.session.id === request.payload.sessionId)
        return active.runtime.sessionStore.load(request.payload.sessionId) ?? active.session;
      // Fall back to sqlite if we have a runtime to ask.
      if (active)
        return active.runtime.sessionStore.load(request.payload.sessionId);
      return null;
    },
  );

  // Issue #33: the provider restriction on a session (folder constraint
  // or read taint), `null` when none applies or the session is unknown.
  // Like the HTTP route, a restriction carries `channelsAllowed`: whether
  // the session's content may go to a chat channel or phone push now
  // (false without the runtime's egress check: fail closed).
  router.registerObjectPayload<GetSessionPayload, (ProviderRestriction & { channelsAllowed: boolean }) | null>(
    "get_provider_restriction",
    (request) => {
      const id = requireSessionId(request.payload.sessionId);
      if (!active) throw new SidecarRequestError("invalid_request");
      const session = active.session.id === id
        ? (active.runtime.sessionStore.load(id) ?? active.session)
        : active.runtime.sessionStore.load(id);
      if (session === null) return null;
      const restriction = active.runtime.providerRestrictionFor?.(session) ?? null;
      if (restriction === null) return null;
      const refusal = active.runtime.egressRefusal ? active.runtime.egressRefusal(session, "channels") : "no egress check";
      return { ...restriction, channelsAllowed: refusal === null };
    },
  );

  // Issue #39: the fusion project card's view and the person's verdict.
  router.registerObjectPayload<GetProjectPayload, { sessionId: string; view: ProjectGateView | null }>(
    "get_project",
    (request) => {
      const id = requireSessionId(request.payload.sessionId);
      if (!active) throw new SidecarRequestError("invalid_request");
      const view = active.runtime.projectState?.(id) ?? null;
      return { sessionId: id, view: view !== null && request.payload.evidence === true ? withProjectGateEvidence(view) : view };
    },
  );

  router.registerObjectPayload<ProjectDecisionPayload, ProjectDecisionResult>(
    "project_decision",
    async (request) => {
      const payload = (request.payload ?? {}) as unknown as Record<string, unknown>;
      const id = requireSessionId(payload.sessionId);
      if (!active) throw new SidecarRequestError("invalid_request");
      const decision = parseProjectDecision(payload);
      if (typeof decision === "string") throw new SidecarRequestError("invalid_params");
      const { runtime } = active;
      if (runtime.projectDecision === undefined) throw new Error("this agent takes no project decisions");
      if ((runtime.projectState?.(id) ?? null) === null) {
        return { ok: false, error: { code: "no-project", message: `no project on session ${id}` } };
      }
      const outcome = runtime.projectDecision(id, decision);
      if (outcome.ok) {
        return { ok: true, view: outcome.view, userMessageOrigin: "runtime", continueMessage: projectContinueMessage(outcome.view, decision) };
      }
      const current = runtime.projectState?.(id) ?? null;
      return { ok: false, error: outcome.error, ...(current === null ? {} : { view: current }) };
    },
  );

  // Issue #111 review: the person's call on a backlog item.
  router.registerObjectPayload<ProjectBacklogDecisionPayload, ProjectBacklogDecisionResult>(
    "project_backlog_decision",
    async (request) => {
      const payload = (request.payload ?? {}) as unknown as Record<string, unknown>;
      const id = requireSessionId(payload.sessionId);
      if (!active) throw new SidecarRequestError("invalid_request");
      const decision = parseBacklogDecision(payload);
      if (typeof decision === "string") throw new SidecarRequestError("invalid_params");
      const { runtime } = active;
      if (runtime.projectBacklogDecision === undefined) throw new Error("this agent takes no project decisions");
      if ((runtime.projectState?.(id) ?? null) === null) {
        return { ok: false, error: { code: "no-project", message: `no project on session ${id}` } };
      }
      const outcome = runtime.projectBacklogDecision(id, decision);
      if (outcome.ok) return { ok: true, view: outcome.view };
      const current = runtime.projectState?.(id) ?? null;
      return { ok: false, error: outcome.error, ...(current === null ? {} : { view: current }) };
    },
  );

  // Issue #109: the fusion projects this machine knows (`atomic-agent
  // projects list`), forgetting one, and resuming one as the active session.
  router.register<Record<string, never>, ListProjectsResult>("list_projects", () => {
    const listed = listProjectRows(config.paths.stateDir);
    return { schema: 1, projects: listed.rows, registryProblem: listed.registryProblem ?? null };
  });

  router.registerObjectPayload<ForgetProjectPayload, ForgetProjectResult>("forget_project", (request) => {
    const folder = requireProjectFolder(request.payload?.folder);
    return { schema: 1, folder, forgotten: forgetProjectFolder(config.paths.stateDir, folder) };
  });

  router.registerObjectPayload<ResumeProjectPayload, ResumeProjectResult>("resume_project", async (request) => {
    const asked = requireProjectFolder(request.payload?.folder);
    const stateDir = config.paths.stateDir;
    const folder = listedProjectFolder(stateDir, asked);
    if (folder === null) {
      return { schema: 1, ok: false, folder: asked, error: { code: "not-listed", message: `${asked} is not in the projects list.` } };
    }
    // Said before the active session goes: a project that cannot open leaves it as it is.
    const precheck = openProject(folder, { stateDir, records: stateDirProjectRecords(stateDir) });
    if (!precheck.ok) return { schema: 1, ok: false, folder, error: { code: "project-unavailable", message: precheck.problem.message } };
    await disposeActive();
    const runtime = await buildRuntime(folder);
    const resumed = resumeProjectChat(folder, { stateDir, sessionStore: runtime.sessionStore, projectStore: projectStoreForStateDir(stateDir) });
    if (!resumed.ok) {
      await runtime.shutdown();
      return { schema: 1, ok: false, folder, error: { code: "project-unavailable", message: resumed.problem } };
    }
    const session = resumed.session;
    active = {
      runtime,
      session,
      cancelScope: new TurnCancelScope(),
      eventSink: forwardAgentEvent(session.id),
      // The host asking to resume a project draws its card.
      projectGates: true,
    };
    protocol.emitEvent("session_started", { sessionId: session.id, workingDir: folder });
    return {
      schema: 1, ok: true, folder, name: resumed.name, sessionId: session.id, created: resumed.created,
      view: runtime.projectState?.(session.id) ?? null,
    };
  });

  router.registerObjectPayload<GetProjectProblemPayload, GetProjectProblemResult>("get_project_problem", (request) => {
    const id = requireSessionId(request.payload.sessionId);
    if (!active) throw new SidecarRequestError("invalid_request");
    return { sessionId: id, problem: active.runtime.sessionStore.load(id)?.projectProblem ?? null };
  });

  router.registerObjectPayload<SkillInstallPayload, { name: string; installedAt: string }>(
    "skill_install",
    async (request) => {
      if (!active)
        throw new SidecarRequestError("invalid_request");
      const result = await installLocalSkill({
        sourceDir: request.payload.sourcePath,
        targetRoot: config.paths.globalSkillsDir,
        ...(request.payload.force !== undefined
          ? { force: request.payload.force }
          : {}),
        // A yes is the scan id the refusal named, bound to those findings.
        ...scanApprovalFromIds(request.payload),
      });
      await active.runtime.refreshSkills();
      return { name: result.manifest.name, installedAt: result.installedAt };
    },
  );

  router.registerObjectPayload<SkillUninstallPayload, { removed: boolean }>(
    "skill_uninstall",
    async (request) => {
      if (!active)
        throw new SidecarRequestError("invalid_request");
      const result = await uninstallSkill(
        config.paths.globalSkillsDir,
        request.payload.name,
      );
      await active.runtime.refreshSkills();
      return { removed: result.removed };
    },
  );

  router.register("skill_list", () => {
    if (!active) return { skills: [] };
    const workspace = active.runtime.getSessionWorkspace(active.session);
    if (workspace) return { workingDir: workspace.workingDir, projectSkillsEnabled: workspace.skills.projectSkillsEnabled,
      skills: workspace.skills.entries.map(e => ({ name: e.record.manifest.name, version: e.record.manifest.version,
        description: e.record.manifest.description, source: e.record.source, rootDir: e.record.rootDir,
        disabled: e.disabledReasons.length > 0, disabledReasons: e.disabledReasons, sources: e.sources })), errors: workspace.diagnostics };
    return {
      skills: active.runtime.skillRegistry.list().map((r) => ({
        name: r.manifest.name,
        version: r.manifest.version,
        description: r.manifest.description,
        source: r.source,
      })),
    };
  });

  router.register("shutdown", async () => {
    await disposeActive();
    return { ok: true };
  });

  protocol.emitEvent("log", {
    level: "info",
    message: "atomic-agent sidecar booted",
    context: {
      llamaUrl: config.localModels.url,
      stateDir: config.paths.stateDir,
    },
  });

  return {
    protocol,
    router,
    shutdown: disposeActive,
  };
}

const invokedDirectly = isDirectEntry(import.meta.url, process.argv[1]);
if (invokedDirectly) {
  // The sidecar does not go through `src/cli/index.ts`, so it installs
  // the floor itself — see `installTransportDeadlines`. Idempotent and
  // monotone, so `createAgentRuntime` widening it later is free.
  installTransportDeadlines();
  void bootstrapSidecar();
}

/** A project folder from a host: an absolute path, one line. */
function requireProjectFolder(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 4096 || /[\r\n\0]/.test(value) || !isAbsolute(value)) {
    throw new SidecarRequestError("invalid_params");
  }
  return resolve(value);
}

/**
 * The `sessionId` of a request, refused when it could name a path
 * (issue #74, `session/session-id.ts`): checked before anything else so a
 * bad id is named as such, whatever state the sidecar is in.
 */
function requireSessionId(value: unknown): string {
  if (typeof value !== "string" || !value) throw new SidecarRequestError("invalid_params");
  const problem = sessionIdError(value);
  if (problem !== null) throw new SidecarRequestError("invalid_params");
  return value;
}

/** `canvas` on a `tool_call_result` (ATO-1137): the file an ok `canvas.render` wrote. */
function canvasPayload(result: CompressedToolResult): { canvas?: NonNullable<ReturnType<typeof canvasRecordOf>> } {
  const canvas = canvasRecordOf(result);
  return canvas === undefined ? {} : { canvas };
}
