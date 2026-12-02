# Durable task queue

Status: current
Owner: src/tasks/

This area owns durable task queue. Read [AGENTS.md](AGENTS.md) before changing it.

## Entry points

- [task-store.ts](task-store.ts)
- [task-runner.ts](task-runner.ts)
- [task-types.ts](task-types.ts)
- [task-schedule.ts](task-schedule.ts)
- [task-resume.ts](task-resume.ts)
- [task-pause.ts](task-pause.ts)
- [task-run-summary.ts](task-run-summary.ts)
- [task-report-hold.ts](task-report-hold.ts)
- [task-run-log.ts](task-run-log.ts)
- [task-heartbeat.ts](task-heartbeat.ts)

## Ownership and dependencies

TaskStore owns the durable queue, TaskRunner owns claiming/execution/retry/reporting, and schedule/backoff helpers compute eligibility. The scheduler submits work through runtime; channels and HTTP can create tasks. A queued task is durable state rather than an in-memory timeout, and stopping producers is part of runtime shutdown.

File-trigger events use `TaskRunner.createFileTrigger` and `TaskStore.createFileTrigger`: the content-free event hash and one-shot task share one immediate transaction. Only a committed task consumes an event. Duplicate events return null without a second drain; errors roll back and propagate. Receipts contain only event/file hashes, task id and creation time, never a plaintext path or prompt. Their documented TTL is 24 hours. Startup, file-event transactions and scheduler ticks prune expired receipts; unlink invalidates the file receipts and task deletion, purge or cancellation removes its receipt. Execution still uses the existing `runTurn` FIFO and bound session policy.

## Pause, resume and run history

An operator can pause a waiting task (`pending` -> `paused`) and resume it (ATO-590): `TaskStore.pause` / `resume`, `POST /api/tasks/:id/pause|resume`, `task pause|resume <id>`. Every query that finds work reads `pending` rows only, so a paused task never fires; a resumed recurring task is armed for its next firing after the resume and missed firings are skipped. A running task cannot be paused. "Run now" (`runOne` with `evenIfPaused`, which `POST /api/tasks/:id/run`, `task run <id>` and the TUI use) runs a paused task once and puts it back to `paused` afterwards; a one-shot task that the run ends for good stays ended. Each claim also writes a row to `task_runs` in the same file ([task-run-log.ts](task-run-log.ts)): start, end, outcome, error and session, newest first through `listRuns`, `GET /api/tasks/:id/runs` and `task runs <id>`, at most 200 per task. The table sits outside the numbered migrations, like `run_owner`, and the history is best effort: a write that fails never fails the transition it follows.

## Resuming an interrupted run

A run cut off from outside (the boot sweep took it back from a dead process, or a shutdown left a one-shot task due) is continued from its session's checkpoint rather than started over ([task-resume.ts](task-resume.ts), ATO-1109): the turn's message starts with a note saying how far the cut-off run got, and the session's progress marker records the task id and the resumes spent. Resumes after a crash or kill count towards `agent.task.maxResumes` and back off on the retry curve; past the limit the task fails with a sentence saying why. A run a person stopped is never resumed. `agent.task.resumeInterrupted: false` restores the fresh re-run.

Startup cleanup drops abandoned incognito sessions’ tasks before task recovery, including running tasks with a recorded owner proven gone and running tasks with no recorded owner. A null owner means unknown ownership, not proof that a process died: once the chat itself is orphaned, upstream ATO-1654 removes those ownerless claims at any age, including recent ones. A live or potentially live claim, including unreadable or malformed ownership metadata, keeps the chat and every task unchanged for a later startup; age alone never proves such an owner dead. The purge checks ownership and removes tasks, runs and ideas in one immediate transaction. It uses secure deletion. After the whole sweep, one best-effort rebuild and WAL truncation remove legacy page remnants. Deleting legacy private ideas also schedules compaction even without task rows. An unchanged database needs no compaction. A failed rebuild/checkpoint is warned and retried at a later boot through the content-free `task_private_cleanup` marker in tasks.sqlite, even after the last private chat is gone; it never retains the transcript. Until a later compaction succeeds, already-deleted private bytes may remain in free pages of tasks.sqlite or in the WAL; compaction is retried automatically at every startup. The runtime excludes retained/orphan incognito session IDs from `recoverInterrupted` through `skipSession`, including later boots. Direct TaskStore callers must supply the same filter: without it, age-based recovery can change an old unreadable/malformed claim to pending during that boot, allowing its deletion at the next incognito sweep. In that standalone flow, preservation lasts only one boot. Tasks belonging to other sessions follow normal recovery.

Task creation records whether its bound chat is incognito. If a marked task reaches the runner after that chat is gone, the runner purges the task and its run history before executing its prompt. Ordinary recurring tasks, including rows from before the privacy flag was added, keep their history and can recreate a missing chat. With provider constraints that disallow recreation, the task stays saved as `blocked`.

## Pausing a recurring task

A recurring task can be paused and resumed ([task-pause.ts](task-pause.ts), ATO-21; Telegram's `/cron pause|resume` uses it). It is a thin layer over the queue's own `paused` state (`TaskStore.pause` / `resume`, ATO-590) that returns a refusal reason instead of throwing and only takes recurring tasks; a run in progress is refused. Resume arms the next firing after now, so firings that fell inside the pause are skipped. Delete is the plain cancel.

## Task board

The board (ATO-2257) projects eligible ordinary tasks into the `todo`, `doing`, `review`, `blocked` and `done` lanes. The [lane rules](task-board-lanes.ts) follow queue status until someone sets a visual lane. A newer task run returns the card to its status lane. Notes are bounded plain text and assignees are display labels. Editing any of these fields leaves the queue status, execution policy, approval and dispatch alone. The HTTP routes use the existing Run now operation separately.

[Passive metadata](task-board.ts) is bound to the task and stored session birth. Incognito, unbound, missing and legacy births without a verifiable identifier have no board projection. The board reads at most 100 candidate task rows and joins metadata only for allowed tasks. The optional table admits at most 4,000 metadata rows, with notes limited to 2,000 characters and 8,000 UTF-8 bytes. Patch, quota and mutation use one immediate transaction. SQL triggers remove rows on task deletion or reassignment, including from an older writer. An unavailable board still presents eligible tasks in their status lanes. Read notes as plain text, outside model prompts.

During an attested scheduler turn, `tasks.request_review`, `tasks.block` and `tasks.comment` annotate its own card. The winning SQLite claim records a nonce, and the runner binds it to the task, run, persisted session and birth. The runtime activates the resulting capability only inside that turn's FIFO callback and revokes it on exit or cancellation. The action rechecks the claim in the same transaction that writes the lane and comment. Card comments are bounded, scoped to the task and session birth, and stored as plain text. Operators read them on demand through the [scoped HTTP card endpoint](../http/README.md). An admitted `tasks.block` records an intent for the current host nonce in the lane/comment transaction. A later `tasks.request_review` in that same attempt withdraws it. A board edit over HTTP only changes the displayed lane. When the run leaves a retry or a future recurring firing, settlement verifies that nonce and pauses the waiting row in the same SQLite transaction. One-shot terminal results stay terminal.

The failure fuse pauses a pending retry after three consecutive, attested failures. The count survives a restart and does not rely on best-effort run history. The fuse note contains a fixed reason. A check that cannot commit both the note and board lane leaves the retry eligible. Completion, interruption and cancellation break the streak. A person uses Resume or Run now on the paused task to start a fresh streak. Recovery discards uncommitted intents. Schema v6 extends the writer fence to the lifecycle rows. Execution as the display assignee remains deferred.

An authorized operator may replace a card's dependency list through the scoped board endpoint. Every prerequisite must be a one-shot task in the same ordinary session and birth. A card can have up to 20 links. A prerequisite releases the card only after its task actually completes. Moving the prerequisite to Done is presentation only. A deleted or rebound prerequisite stays unresolved until the person replaces the list. A new task with the same id does not satisfy the old link.

Task schema v5 introduced the dependency barrier. An earlier writer already holding the database can claim ordinary work. SQLite declines its transition into a guarded card even after all prerequisites complete. An earlier writer cannot reopen the v5 database. The new claim verifies scope and completion under the same immediate transaction that records the durable attempt. The queued turn verifies it again at FIFO hand-over. Both automatic scheduling and Run now use this path. Waiting cards are excluded before the scheduler applies its batch limit. [Port and remaining profile enforcement](../../docs/reviews/w272b-board-dependencies.md).

## Suggestions (ideas)

The agent offers small cards built from its own records ([idea-rules.ts](idea-rules.ts), ATO-458): a task that failed or was blocked in the last 7 days and was never run again (no later task with the same message), and a chat goal that stopped paused or out of rounds in the last 14 days with checklist items open. Fixed rules, no model call, nothing sent anywhere; at most 5 undecided cards of each kind wait at once, counted after decided sources are set aside (dismissed cards take no slot, and a waiting card is never pushed out by newer ones). Each card has a reason, evidence (the task id or chat id with a short excerpt: the error, the open items) and a ready prompt. They live in the `ideas` table of `tasks.sqlite` ([idea-store.ts](idea-store.ts)); `source_key` is unique, so a source that has had a card, accepted or dismissed, never gets another. A refresh adds cards for new sources and removes undecided ones whose source no longer qualifies. Accepting flips the card first (compare-and-swap), then files an ordinary task with the (optionally edited) prompt and links it; a Retry card's task keeps the original's `maxSteps`, `maxCostUsd`, `maxDurationMs` and `notify` and runs in a new chat opened in the original chat's folder (the original task id is on the card as `sourceTaskId`), which keeps the original chat's provider restriction, a refresh records that chat's policy on the card (`ideas.source_policy`, never shown), and a retry whose original chat is gone with nothing recorded is refused while constraints exist and its card retired (`IdeaTaskCarry.sourceSession`, `IdeaUnavailableError`, issue #68, [provider policy](../llm/docs/provider-policy.md#read-taint)); a refused task puts the card back ([idea-service.ts](idea-service.ts)). Surfaces: `atomic-agent ideas` and `/api/ideas`. Mail is not a source: the inbox is read live and nothing of it is stored.

## Task-specific reading

Read docs/queue.md and ../scheduler/README.md for schedule/drain edits; ../http/AGENTS.md for webhooks.

## Validation

`npx vitest run src/tasks`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).


Retry ideas never use incognito tasks, including legacy tasks attached to an incognito chat and when deciding whether a later task supersedes an ordinary failure. A Retry stores `sourceSessionId` separately from its execution `sessionId`, so accepting it still opens a fresh chat. Closing an incognito chat deletes its ideas (including decided history) in the transaction that removes its tasks. Startup, listing and acceptance use the same privacy rule: a Retry whose task is gone must have a recorded source chat that still exists and is ordinary. Private cards are hidden from lists and removed on attempted acceptance or at startup. Existing cards acquire their origin from the task when possible.

The B5a IMAP ingress (#1702 and #1719) is deferred: ambiguous sender headers, domain-wide auto-start and the trustFromHeader bypass can start unverified tasks, and the credential resolver does not refuse tool children. Existing Atomic Mail behavior and #240 extractor fixes are preserved. [B5 review](../../docs/reviews/b5a-imap.md).
