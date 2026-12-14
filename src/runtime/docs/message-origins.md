# User message origins and mention guard

Status: current
Owner: src/runtime/

Mention expansion accepts the person's input after the FIFO/policy frame owns the turn. Generated text must carry runtime origin or literal mention introducers. The [AST guard](../message-origin-inventory.test.ts) inventories the production runTurn/executeTurn/round/submit boundaries, userMessage objects, user-role projections and five shared producers in [the reviewed inventory](../message-origin-inventory.json). This is a reviewed snapshot using the fixed ingress and producer name lists in the test, not a proof that every possible new entry name or alias is discovered. The inventory contains 125 sites; provider/store/rendering records are included so they cannot silently become a new input path. No test automatically rewrites this inventory.

| Source | Runtime construction/forwarding points | Origin or literal boundary |
|---|---|---|
| Human input | CLI run FIFO/prompt, TUI editor/runOneTurn, HTTP compatibility and sidecar, existing authenticated channel handlers | The original typed message remains human. The TUI may append a framed local audio transcript or image text extraction on an editor submission. Turn preparation expands only the typed prefix and marks the attached source as outside content. Ordinary read/input/egress admission applies. |
| Goal first round | runtime-goal.run and runtime-turn-service goal callback | The caller's actual first message retains its origin; generated kickoff/resume/continuation rounds pass runtime origin. |
| Goal slash start/resume | tui/goal/goal-commands runGoalCommand send calls | The generated kickoff/continuation is literalized before the ordinary text-only submit path. Criteria and check output cannot activate mentions. |
| Project continuation | session/project-continue projectContinueMessage/projectFollowup; CLI driveTurn, TUI rich queued input and clients forwarding plain text | The builder literalizes sigils; rich host paths additionally carry runtime origin. |
| Scheduled and triggered tasks | tasks/task-runner execute; runtime-file-triggers, runtime-mail-trigger, idea-service, cron/heartbeat/task producers | Scheduler origin is converted to runtime origin at runtime-turn-service before AgentLoop input preparation. |
| Worker briefs and replacement turns | fusion-delegate and worker-runner runTurn calls | Fusion/worker origin is converted to runtime origin; reserved worker identity also refuses expansion. No subagent.run feature is enabled. |
| Retry/recovery | AgentLoop retry and step recovery; TUI/CLI resubmission; goal-controller rounds | Model recovery text is appended after input preparation, not re-admitted as human input. A user retry rescans the typed prefix; prior source blocks remain data. Generated goal retries carry runtime origin. |
| Skill/plugin slash templates | tui/submit-handler prepareInvocationText and the send/steer/queue paths | Authored template text and plugin-owned substitutions are literalized before inserting human arguments. Typed argument mentions still expand; the exact submitted text retains its association with the raw arguments for read scope. |
| Individually reviewed commands | own-command snapshot/review and chat-orchestrator.runOneTurn reviewed path | The sealed JSON snapshot is kept intact and the turn carries runtime origin; it is not escaped into invalid JSON or expanded a second time. |
| Memory, store, prompt and provider projections | Inventoried userMessage/role:user records after turn admission | Data projection does not call mention admission again and cannot attest human origin. |

Every production site has a stable key and a fingerprint of its input expression and origin conditions; the shared producers have their body fingerprinted. A new unreviewed call matching those fixed names or user-message object, a removed runtime marker, or a changed condition fails the guard. The controls include computed/parenthesized calls and explicit generated @ inputs. Updating the inventory requires reviewing the source and recording the origin or literalization boundary; it is not a new grant.

Behavioral regressions cover goal start/resume, skill/plugin slash text, the existing runtime/project/worker/scheduler boundaries and retry ordering. Construction of a logbook reader is separately lazy with memory disabled; no logbook connection or persona consumer is added.
