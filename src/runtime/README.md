# Runtime assembly and ownership

Status: current
Owner: src/runtime/

Human-only browser scenario commands use [scenario-consumer.ts](scenario-consumer.ts),
composed with the production scope, egress, taint, approval and Playwright
dependencies by bootstrap. `runScenario` is a host operation in the existing
turn service: one FIFO acquisition, fresh session/birth check, native turn mark,
owning async/browser scopes, cancellation and finally cleanup. A factory-owned
`persist:false` chat stays in memory, under the same FIFO and cancellation; it
needs no database turn mark or trace. Admission pins the original object/id/birth
and checks the store's deleted-birth guard. A copied or retired birth refuses. It invokes no
model, recorder or second runtime loop. It suspends session grants/denials under
the FIFO and restores their exact entries after success, failure or cancellation;
operation-local permissions do not escape and an explicit revocation during the
operation invalidates the saved grant snapshot. Its default-off path returns before any
session/store access. [Consumer contract](../tools/browser/README.md#human-scenario-consumer).

This area owns runtime assembly and ownership. Read [AGENTS.md](AGENTS.md) before changing it.

Human-only terminal audio transcription and local image OCR share the owning session's FIFO,
one-shot approval gate and cancellation. The [runtime consumer](media-text-consumer.ts)
attests private scratch and model staging, checks the live offline policy,
looks up already installed engines and returns masked text directly to the
terminal. The text stays in the terminal until the person attaches and sends
it in a user message. The ordinary turn stores that one message and projects
it after the previous turns, with the transcript in the existing untrusted
fence format. Mention expansion, read scope and approval request extraction
use the typed portion. Preparing an attached transcript marks the turn as
exposed to outside content for approval review and Fusion.
[Activation](../../docs/user/local-opt-in-tools.md#trascrivere-un-file-audio).

## Entry points

- [bootstrap.ts](bootstrap.ts)
- [runtime-contract.ts](runtime-contract.ts): public types, re-exported by bootstrap for existing consumers.
- [composition/README.md](composition/README.md): internal construction phases and component owners.
- [turn-controller.ts](turn-controller.ts)
- [steering-inbox.ts](steering-inbox.ts)
- [turn-checkpoints.ts](turn-checkpoints.ts)
- [session-rewind-service.ts](session-rewind-service.ts): taking a chat back to a question with its files (chat and files, chat only, files only), shared by the HTTP rewind routes and the terminal's `/rewind` (ATO-2467).
- [llm-fallback-seam.ts](llm-fallback-seam.ts)
- [session-provider-policy.ts](session-provider-policy.ts) and [fusion-policy-degradation.ts](fusion-policy-degradation.ts): the provider-policy frame of each turn, fusion worker stamps and what a folder constraint leaves of Fusion ([provider policy](../llm/docs/provider-policy.md)).
- [session-workspace.ts](session-workspace.ts): per-session cloud preparation; [workspace contract](docs/cloud-workspace.md).
- [session-director.ts](session-director.ts): a fusion session's director and preferred worker (issue #37); see "Fusion director" below.

## Ownership and dependencies

An opted-in HTTP turn may pass an ephemeral Office publication scope explicitly
through runTurn, the loop, step and batch dispatcher. It follows the existing
FIFO and never enters model/provider requests or a worker's independent turn.
Only builtin writer completions can attach opaque per-invocation receipts;
the owning HTTP stream consumes them after fresh visibility/birth checks.
Settling or cancelling the request closes this scope; it grants no reads,
approvals or persistent trust. [Scope](../tools/os/office/office-publication.ts).

Plain completions, side questions and prompt enhancement run each logical call in a fresh Privacy Shield archive. Their policy/fallback partitions remain stable, and concurrent callers cannot restore each other's placeholders. Session-title generation uses the same request scope; ordinary chat turns retain their session archives. See [Privacy Shield](../privacy/README.md).

Compaction (including memory flush), next-step, risk and browser extraction, memory reflection/rewriting/linking/voting/reconciliation, each consolidator cluster and each skill-eval judge case also own fresh per-call archives. Side questions use this same scope, including draft and overlapping calls, with one archive per request. Stored and live read taint resolve the same originating chat ID across auxiliary routing prefixes. A successful rollback or rewind releases the chat archive after the new history is saved.

Bootstrap orders construction phases, assembles AgentLoop dependencies and returns the public runtime. Internal composition components hold catalog, trace, telemetry and turn state; they receive named dependencies and callbacks. They cannot import bootstrap, and consumers outside bootstrap cannot import them. TurnController owns per-session FIFO scheduling; SteeringInbox owns pending corrections. The runtime supplies live getters to consumers so a provider or tool change can take effect without rebuilding every frontend. [Lifecycle](docs/lifecycle.md) documents resource ownership, shutdown order and existing failed-start limits.

For a composer context preview, `previewPrompt` delegates to composition/runtime-prompt-preview.ts: it builds an in-memory prompt with live descriptors and the optional draft, without inference, recall prefetch or persistence. Unknown session IDs raise `SessionNotFoundError`.

The turn service captures [model behavior settings](../llm/docs/model-mode.md) once per turn, shares that snapshot with Fusion workers and reflection, and passes it to each provider attempt. Preview describes the next turn's saved settings without writing. Cloud model-visible messages are persisted before inference under the turn owner. Each cloud/fallback transition rebuilds against the attempted policy and window; the serving policy also controls tool-output retention. Local-only requests retain their existing preparation. Separate actual-model metadata reaches only vision dispatch; it does not rebuild text prompts or change text retention. General run-mode resolution stays as on main, including route notes, catalogs, budgets and plan context. Only vision local-only admission recomputes posture against a turn provider pin. The async turn context carries that pin solely for pixel admission; worker frames set their own pin rather than leaking the parent choice.

For tool integration read composition/runtime-tool-catalog.ts; for provider hot swap read composition/runtime-inference.ts and runtime-local-profile.ts. For sidecar locking read composition/runtime-turn-service.ts and turn-controller.ts. For memory sub-call cancellation read composition/runtime-memory-services.ts. For a channel/store shutdown race read composition/runtime-lifecycle.ts and docs/lifecycle.md. [Component routes and tests](composition/README.md) link each task to its owner.

The startup incognito sweep runs before task recovery. It removes the orphan chat’s tasks, Fusion checkpoints, spilled outputs, file checkpoints and trace before deleting its session row. If task-row deletion fails, the chat stays available for the next startup. Database compaction is separate: once after the sweep, it retries the content-free marker in tasks.sqlite. A VACUUM/checkpoint error is logged and leaves that marker for another boot, without retaining the chat or transcript. File checkpoint failures are retried separately. If incognito cleanup fails before the row can be deleted, HTTP returns `503 incognito_cleanup_failed` and the chat can be cleaned up on retry or restart. New tasks bound to a stored incognito chat record that fact at creation. If the chat is already gone when such a task is claimed, the runner purges the task and its run history. Ordinary recurring tasks and records from before the flag was introduced still follow the usual recreation and provider-policy rules.

If an artifact remains locked, its pending incognito removal marker stays under the file checkpoint root in `.pending-incognito-removals`. Startup retries until the cleanup succeeds and warns on each failed attempt. After releasing the lock, restart the runtime. If the error persists, remove the affected private artifact from the trace, checkpoint, Fusion run or spill directory before removing its marker.

When a new session already uses the same ID, startup drops the old marker and skips artifact deletion to protect the new chat. Traces and checkpoint indexes are keyed by session ID, so the new chat may pick up artifacts from the old incognito chat. In particular, old checkpoints may appear in the restore list. Use a fresh ID when opening a new chat after an incognito cleanup failure.

## Fusion director

With `llm.runMode.fusion.team`, each session has its own director, stored in its metadata (`session/session-fusion-team.ts`), never in the global config. `executeTurn` reads it (`sessionDirectorChoice`; a caller's `director` / `worker` option is checked against the team and stamped first; a named worker the folder refuses is refused with the provider refusal), in the fusion mode refuses one the folder's policy refuses with the provider refusal (another mode keeps the stamp, unenforced), resolves the run mode with it (`resolveCurrentRunMode(choice)`: fusion holds whatever the active provider is), heads the session's fallback chain with it (`setTurnPrimary`, not a pin) and asks its link for its model (`turnModel` at the link seam). The turn's `llm` stamp is per turn. `SessionTeamChoices` holds the choice for the turn's length so ambient readers (the live run mode in bootstrap, the tool catalog gate, `FusionDelegateDeps.currentWorker`; `fusion.delegate` reads the director from the run mode) see it; a fusion worker borrows its parent's. A picked director (one usable, or the team's default of several; usable is `teamMemberReachable`, so a signed-out or missing CLI is not picked) is stamped and said once as `fusion_director_notice`, except that a team listing one director which is the orchestrator leg itself (`isOrchestratorLeg`: a team made from the seats, issue #71) leads unstamped and unsaid, as the leg did; when the director's link falls over and another link answers, the route's main leg names that link and a `fell-over` notice says so; a Codex CLI director gets one line, on the first turn it leads, that its own `model: "orchestrator"` tasks go to workers (the `cliToolsStayOn` refusal stays). The chat's reviewer (issue #71, `reviewer` option: a team reviewer, `"none"`, or `"team"`, which clears the stamp so the team picks again) is stamped the same way (a named one the folder refuses is refused with the provider refusal); `resolveSessionReviewer` reads it for the turn (`SessionTeamChoice.reviewer`, held whenever the team exists, even when no director leads, `FusionDelegateDeps.currentReviewer`, the plan context): a stamp the team no longer lists or the folder refuses is dropped and the team picks. `fusionTeamRoster` lists the team by role with `usable` / `reason` / `why` for a chat's folder and the runtime's reachability, for the frontends' seats (`GET /api/fusion/team`). No team: nothing changes.

Legacy Fusion model overrides apply to the orchestrator’s own fallback link and to the assigned worker or side call. Internal Fusion workers may request a configured model from a local OpenAI-compatible endpoint. Project model pins remain cloud-only.

## Fusion project

[composition/runtime-project.ts](composition/runtime-project.ts) (issue #39) is the person's side of `SessionState.project`. `runtime.projectState(sessionId)` returns the `ProjectGateView` a surface draws (types in `session/project-gate-view.ts`, built by `tools/fusion/project-gate-view.ts`); `runtime.projectDecision(sessionId, decision)` applies `applyProjectDecision` between turns only (`turn-running` while the session is busy in this process or its stored status is live with an owner process still alive, `SessionStore.liveTurnElsewhere`, a turn of another process on the state dir; a status a crashed process left behind does not block, issue #74), with hard caps, re-estimates and the cheaper/quality variants computed from the live team, prices, folder policy and limits (`liveProjectInputsFrom`; the daily limit holds the next milestone, `nextMilestoneOf`: a failed one at its gate, else the one approved or running, else the one an approval would start by the session's own rule, `milestoneToApproveNext`, issue #80), persists the session and returns the project and view or a typed error. Every decision and every turn that moves the gate (`onProjectTurnEnd`) emits `project_gate` with the full view.

B7a4 keeps upstream #1576 deferred: no local-fallback question, answer file or HTTP route is added until operator consent cannot be forged with an inherited owner credential. Existing fallback policy and manual controls remain in force. [Review](../../docs/reviews/b7a4-local-last-resort.md).

## Task-specific reading

Read docs/lifecycle.md before changing ownership, shutdown or steering; ../llm/docs/fallback.md before changing fallback wiring.

## Validation

`npx vitest run src/runtime`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

Context compaction is owned by [context-compaction.ts](context-compaction.ts) and [its runner](context-compaction-runner.ts), which chooses between [the bounded model summary](context-compaction-model.ts) and [the extractive builder](compaction-extractive.ts), or uses [a rolling summary](compaction-rolling.ts) that [the background scheduler](compaction-background.ts) extends between turns. Both summaries share [the note for a request still handled after the cut](compaction-open-request.ts). With `agent.compaction.memoryFlush` on, [the memory flush](compaction-memory-flush.ts) first stores dated observations about the compacted records as a memory note (ATO-676); never for an incognito chat (ATO-586). Read the [compaction contract](docs/compaction.md) for control requests, checkpoints, budgets and cancellation.

## Memory and restricted project lessons

When the director, plan reviewer or worker receives an active lesson from a provider-constrained project, runtime refuses memory writes and skips reflection for the rest of the turn. The stable tool prefix stays the same. Segmented reflection skips any window containing an exposed turn, including after its lesson has been retired. Compaction still saves its checkpoint, but skips the memory flush when the compacted span includes part or all of an exposed turn.

Side questions use a separate btw: routing partition and do not mutate the owning chat or its stable prefix. Every call has a fresh Privacy Shield archive, including draft, concurrent same-chat, failed, cancelled and incognito calls. The temporary archive is never inserted into the session registry.

B7a5 recognizes start_pending before the managed engine lock exists. A free-lock marker has no lockOwner attribution and keeps the existing no-process wait ceiling; actual live/reused lock-owner behavior is preserved. [Review](../../docs/reviews/b7a5-start-marker.md).

Instruction discovery and export write protection share [the instruction/profile path definitions](../config/project-instruction-paths.ts), including Darwin/Windows case folding. Export protection covers nested names and ancestors through the Git top level using the same credential-filtered Git lookup.

C2b keeps upstream #1606 deferred: ATOMIC_AGENT_NEXT_STEP_URL, ATOMIC_AGENT_NEXT_STEP_MODEL and ATOMIC_AGENT_NEXT_STEP_API_KEY are not supported settings. Suggestions continue through the configured model; a separate endpoint requires the same provider policy, privacy and credential controls. [Candidate evidence and reopening tests](../../docs/reviews/c2b-next-step-endpoint.md).

C1b treats the subagent turn origin as Fusion for human-turn analytics, suggestions and experience formation. Public worker turns still use runTurn; the sidecar executeTurn seam remains already locked. Local model permissions are based on worker metadata and configured models, never solely on the origin string.

The profile loader receives the live tool catalog and worker ceiling. Loading a profile never grants tool execution: the worker filter, dispatch, approval, original-input and provider guards still apply.

B7b3 keeps the external llama.cpp `/props` served-model callback unavailable. Existing provider policy and configured routing remain in place; a future probe must pass provider/host/project egress/offline admission before the request and retain credential origin and response limits. [Review](../../docs/reviews/b7b3-external-llama.md).

Headless resume uses runTurn with requirePublicSession: after acquiring the ordinary TurnController lock, the turn service loads visibility and transcript from one SessionStore snapshot and refuses an unavailable chat without using the caller's stale copy. This flag only narrows admission; it grants no tool, approval or read permission.

W17.1 shares [the rewind service](session-rewind-service.ts) between HTTP and the terminal. The service reloads and checks session birth identity, owns the existing TurnController lock for all three scopes, binds preview planHash/transcriptRev and rechecks after file IO. Failed files preserve chat/copies by default; a rejected store save preserves recovery state and reports a stale/partial result. HTTP ingress keeps its own scope/visibility contract; the local operator is not an HTTP role. File-only never saves or truncates chat state. No previous-reply archive is enabled.

Rewind fingerprints include a digest of the session birth as well as the transcript. A preview from a deleted birth cannot authorize a reimport with the same id, rows, timestamps and copies. The birth id itself is not exposed. Older fingerprints require a fresh preview.

Local usage breakdowns use [the tool observer](usage-tool-observer.ts) through explicit host event routing. It retains the existing ordinary-owner/birth/privacy permit and captures project/session metadata before inference; a completion is classified by the actually served model. The observer only records bounded projected labels and counts; it cannot dispatch tools, approve gates, change daily budget settlement or authorize model callbacks.

The link-attempt seam closes an internal request-local completion boundary immediately after successful transport, before synchronous settlement, usage meters and optional history writes. It captures the registered observer's own clock directly, before later trace/presenter I/O. The hook is omitted from provider requests and reads no provider timestamp. Its failure cannot skip accounting; failed or abandoned streams emit no successful boundary. Owner/birth/privacy capture, synchronous history and count-once completion paths stay in place.

A smaller known local link still goes through prepareForLink and its window guard before either unary or streamed send; same/larger local windows retain the built prompt. This reconstruction preserves the private R10 completion hook. Settlement and history remain synchronous after the successful transport boundary.

The turn service owns the host-only workspace write-grant lifecycle from #1756: bootstrap supplies ApprovalGate.turnWrites, a non-worker turn opens one owner inside the FIFO/already-locked execution seam, and the outer finally closes it after every outcome. The caller signal and each real write-dispatch signal revoke synchronously on cancellation; the store is absent in narrow embedders unless they explicitly supply it. [Approval contract](../approval/README.md).
