# Scheduler

Status: current
Owner: src/scheduler/

Owns due-task polling, skips re-entry and waits for in-flight drain at stop. Does not own per-session state or bypass runtime FIFO.

Processes sharing one state dir (the desktop's `atag serve` and the TUI, ATO-416) each run a scheduler; [leadership](scheduler-leadership.ts) lets only one drain on interval ticks: the live `telegram.lock` holder when this process wants Telegram, otherwise the holder of `<stateDir>/scheduler.lock` (waiters take over when the holder exits or its pid dies). A single process always leads; an explicit `tickOnce` is not gated; `stop` releases the lock after the drain.

File triggers (ATO-441): each `fileTriggers` entry in config.json watches one file or folder while this process leads (`onLeadershipChange`; leadership loss and `stop` close the watchers) and files a task with `triggerSource: "file"`, never calling `runTurn` itself. [Manager](file-trigger-manager.ts) caps watchers at 16 and refuses a filesystem root, the home directory and its parents ([guard](file-trigger-guard.ts)); a [watcher](file-trigger-watcher.ts) skips `node_modules`/`.git`, never fires for files already there at start, debounces per file, dedupes by path+mtime+size, and stops with a warning past `maxFiles` or on a watcher error. With `contains`, only bytes appended since the last look are read ([tail](file-trigger-tail.ts)). Production seams (chokidar, `node:fs`, timers) live in [file-trigger-chokidar.ts](file-trigger-chokidar.ts). Definitions are read at startup; edits apply on restart, like webhooks. Matched log lines go into the task prompt as data from the file.

Hand-over (ATO-2508): a delivered debounced event is filed before rechecking leadership; the receipt prevents duplicates even when the former leader no longer owns the lock. The event key (trigger, path, mtime, size) is forwarded to `TaskRunner.createFileTrigger`. [TaskStore](../tasks/task-store.ts) commits a hashed, content-free receipt and the new task in one immediate SQLite transaction. A crash before commit rolls back both; an insertion error never consumes the event and never fails open. Receipts expire after 24 hours and are pruned at startup, on event transactions and on scheduler ticks. A file unlink clears the corresponding hashes and in-memory signatures. Task cancellation, deletion or purge marks the receipt `cancelled` and still blocks late duplicates; deleting the task also clears its task ID from the receipt. Only expiry or file unlink removes the receipt. Existing files at watcher startup remain ignored; this deduplicates delivered events and does not replay events missed while every watcher is offline.

Example entry:

```json
"fileTriggers": {
  "inbox-pdfs": {
    "path": "~/Inbox",
    "glob": "*.pdf",
    "events": ["add"],
    "userMessageTemplate": "A new PDF arrived: {{path}}. Read it and file a short summary."
  },
  "app-errors": {
    "path": "~/logs/app.log",
    "events": ["change"],
    "contains": "ERROR",
    "debounceMs": 2000,
    "userMessageTemplate": "New errors in {{name}}:\n{{lines}}"
  }
}
```


`sidecars` is periodic work for the leading process, ticked after the leadership check on each interval tick: today the [mail trigger](../atomic-mail/README.md) (ATO-601). With a leadership gate, the first interval that observes newly acquired ownership only drains tasks; sidecars start from the following interval (#1735). `poke()` can acquire leadership and drain tasks but cannot consume this settling interval. `tickOnce()` never starts sidecars. Each sidecar throttles itself; a rejection is logged.

Each leadership period has a fresh sidecar AbortSignal. When this process observes that it lost leadership, it aborts that signal; `stop()` also aborts it. Cancellation is cooperative: the scheduler neither waits for old polls to settle nor rolls back effects already committed. A stalled old process may not notice the handover promptly, and a poll that ignores cancellation may continue. The delay is a timing mitigation, not cross-process exclusion or fencing. `TASKS_SCHEDULER_TICK_MS` is configured per process: different intervals, a poll longer than an interval, or a delayed old event loop can still overlap old and new polls. In particular, the mail trigger's seen-ID read/modify/write is not a cross-process transaction and duplicate task creation remains possible in that overlap. Strong exclusion would require coordination around that shared state, beyond the one-tick delay.

[keep-awake.ts](keep-awake.ts) (ATO-592, `ATOMIC_AGENT_TASKS_KEEP_AWAKE`, default `off`): `while-working` holds `caffeinate -i -w <pid>` (macOS) or `systemd-inhibit` (Linux, when installed) for each task drain and each turn (`holdWhileRunning` around `runTurn`/`executeTurn` in bootstrap); there is no `always` mode, and the scheduler itself never holds; Windows has none. `poke()` (`POST /api/tasks/wake`, the desktop's resume signal) runs a gated tick at once.

Entry point: [scheduler.ts](scheduler.ts). Read the root instruction route and the underlying domain instructions before cross-domain changes.

Checks: `npx vitest run src/scheduler` when tests are present; `npm run lint`; `npm run docs:check`.


A file event already delivered to a watcher may file its task after leadership moves. On leadership loss the old watcher stops intake, cancels debounce timers and delivers pending events through the atomic receipt/task transaction before closing. This also covers a tick that notices the loss before debounce finishes; the new watcher may have ignored the file as pre-existing. A competing delivery with the same signature loses the claim and creates no task. Normal runtime shutdown calls `Scheduler.stop()`, which notifies `setLeader(false)` and attempts pending delivery within the stop grace below, just as on leadership loss. Calling watcher/manager `stop()` directly, reload and watcher errors discard pending events. Task execution still uses the durable queue and W2.1 turn lock; a stopping task runner refuses new tasks, including deliveries attempted during runtime shutdown.

Receipt pruning first checks the age index with a read. Startup and idle scheduler ticks only issue a deletion when an expired receipt exists, avoiding a write lock on every tick without delaying TTL expiry.

Each watcher has a fixed 2-second stop grace, shared by pending delivery and closing its native handle. Watchers stop in parallel, both on shutdown and when reload removes or replaces several entries, so closing them shares the same bound instead of adding one grace per watcher. On expiry the watcher logs a warning and discards remaining events; a late stat/read completion cannot file a task or run queued callbacks. Native I/O already in progress may remain unresolved, but no longer blocks scheduler shutdown, leadership release or a subsequent leadership acquisition. This grace is separate from the scheduler's task-drain grace.

Creating a trigger also has a fixed 2-second grace, shared by the root stat and watcher opening. Expiry skips that trigger with a warning, continues to other roots and schedules a retry on the next leading interval tick. At most two stat/open attempts may remain outstanding per root. Further ticks wait for a slot before retrying that root, while healthy watchers continue to run. Stop and leadership loss cancel creation immediately, including a create queued before the loss, and do not wait for its grace. A late root stat cannot start a watcher; a native handle returned after abandonment is closed and its callbacks cannot file tasks. Already-running watchers still use their stop grace above.

Leadership loss flushes pending events before their debounce finishes; it does not wait for a stable file signature. With a `change` trigger, one ongoing write can therefore produce two tasks across handover: the old leader files the current mtime/size, then the new leader observes further bytes and files a different mtime/size. The atomic receipt deduplicates identical signatures, not a whole writer operation. If one task per completed file is required, watch `add` in an inbox where producers only publish completed files, rather than a file being appended to. No stability interval or exactly-once-per-write guarantee is provided.


If filing a file-trigger task fails (for example a full task database), the transaction rolls back its receipt and task. The watcher logs the failure and does not automatically redeliver that event. Change the file, or remove and re-add it, to deliver it again after resolving the storage error. This is the existing delivery limitation; transaction rollback does not itself retry a watcher callback.
