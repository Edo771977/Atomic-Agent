# External agent import

Status: current
Owner: src/import/

Imports sessions, skills and notes from other agents. AGENTS.md in the Codex importer is an external input filename, not a reference to this repository guide; do not rename it during documentation migration.

The [atomic-desktop](atomic-desktop/atomic-desktop-importer.ts) source is not another agent: it merges the desktop app's former state dir into the shared one (ATO-416) through the store APIs; see the [CLI guide](../cli/README.md#desktop-state-merge).

Projects and folders: every session importer tags each session item with the group it had at the source (the folder it ran in, or a Claude app project), and [grouping.ts](grouping.ts) turns those tags into desktop Projects (`projects.json`, when the folder exists on this computer) or chat Folders (`chat-folders.json`), idempotently. `atag import` and the TUI run it after each importer (`groupImportReport`); the group rows land in the report as `projects` / `folders` items.

Two sources are not another coding agent's state dir: [claude-app](claude-app/claude-app-importer.ts) reads the Claude data export (.zip or its folder; claude.ai and the Claude desktop app), and [atomic-agent](atomic-agent/atomic-agent-importer.ts) reads another Atomic Agent data folder, keeping its projects and folders as they were. A provider it brings over never keeps its `apiKeyCommand`, with or without secrets: that is a program the agent would run. It keeps an `apiKeyEnvVar` or `extraApiKeyEnvVars` name only when that is the known variable of the endpoint it talks to (`GROQ_API_KEY` at api.groq.com), the same filter as the shared setup import (`setup-share/known-provider-env.ts`); otherwise a tampered `config.json` could send this computer's key to a `baseUrl` of its choosing. An OpenRouter, AI/ML API or Gemini provider also loses a `baseUrl` that is not its kind's own endpoint, since those kinds send a built-in key (`OPENROUTER_API_KEY`, `AIMLAPI_API_KEY`, `GEMINI_API_KEY`) with no key field at all. The report names the dropped fields (never their values) and says to check them in the source's `config.json` and add them back by hand ([provider-import-reason.ts](atomic-agent/provider-import-reason.ts), ATO-1716).

Entry point: [index.ts](index.ts). Read the root instruction route and the underlying domain instructions before cross-domain changes.

C3a keeps chat-export facts extraction (#1584) deferred. The collector, extractor and saver remain unavailable until operator approval, runtime credential masking and enforced output limits are established. Existing session importers remain available. [Evidence](../../docs/reviews/c3a-user-facts.md).

C3b also defers the background facts service (#1642), including its loopback-only classification and test-typing follow-ups: archive limits, read admission, job scope, disabled memory and operator approval must be established together. No facts receipt directory is created. This does not harden the existing Claude session importer; the review exercises that reader only as reused by the deferred service. [Evidence](../../docs/reviews/c3b-import-jobs.md).

Checks: `npx vitest run src/import` when tests are present; `npm run lint`; `npm run docs:check`.

Atomic Desktop import skips incognito tasks and tasks bound to incognito source chats, including legacy tasks without the privacy flag. The session privacy check reads the source snapshot even for a tasks-only import. Skipped tasks and their run history are not copied; only their count enters the summary.

Hermes Python plugins are not executable imports in this fork. Upstream #1639 is deferred pending operator TUI trust bound to plugin content, protected plugin/shim writes and sandboxed egress. [B6a review and reproduction](../../docs/reviews/b6a-hermes-bridge.md).

W5.1b discards imported apiKeyCommand, subscriptionCli.binPath, subscriptionCli.extraArgs and unknown credential-variable names. An unrecognized or foreign baseUrl or url withholds the provider entry, including with migrateSecrets, rather than activating default keys after deleting its address. Exact known credential destinations remain eligible. MCP stdio transport.command and transport.args retain their structure for review. Every MCP transport, including remote HTTP/SSE, arrives disabled from Atomic Agent, Claude Code and Oh My Pi until the operator enables it. Session tool-call arguments are transcript data and are not executed by import.

The CLI refuses import whenever ATOMIC_AGENT_TOOL_CHILD is present, before opening stores or writing config.json or .env, independently of shell approval. Secret migration accepts only known credential-variable names (including account suffixes), never runtime controls such as NODE_OPTIONS, LD_*, DYLD_*, PATH or ATOMIC_AGENT_*. Import has no confirmation flag or stored provider executable candidate; the operator must review the source and re-enter omitted settings using the protected configuration path. This is configuration import; C3b and secret-value APIs remain deferred. Reports use field names, source filenames without private directories, and fixed diagnostics.

Skill scripts are copied as part of the installed skill directory; they are not executed during import. Provider executable-field removal is not a script sanitizer: it does not rewrite executable files, shell fragments or instructions in SKILL.md. Review a skill's scripts and instructions before using it; subsequent tool execution remains subject to the normal dispatch guards.

For another Atomic Agent folder, cron is opt-in and off by default. Selected task records and their schedules are retained by the existing task-store merge, apart from the existing incognito exclusions; imported task instructions are not rewritten or disarmed by the provider filter. A retained active schedule can later start work through the existing task runner. Review those records before choosing cron import. Copying records does not execute their commands during the import itself.

Explicit session import creates a fresh birth identity when the destination id is absent, retaining source createdAt/updatedAt and deterministic ids. This permits reimport after deletion even with old dates. Growth and overwrite of an existing chat preserve its destination birth. Shared reconciliation reports `skipped` with reason `deleted` if save returns false (for example when deletion races an update), instead of claiming migration. Atomic Desktop session batches likewise mint fresh birth ids before insertMissing; source databases are unchanged. This rule applies to Claude Code, Codex, Hermes, Pi, Claude app and the desktop/Atomic Agent merge paths.

Imported local provider model modes equal to the shared inferred default are omitted for version 80 or older/unversioned sources, matching the [v81 migration](../config/docs/compatibility.md). Older writers saved these automatically, so import must not turn them into explicit local-only image restrictions. Cloud modes, non-default modes and per-model overrides survive; an old manual choice equal to the default must be selected again after importing an old file. Version 81+ imports retain explicit saved modes.

Atomic Desktop onItem reports reason deleted when insertMissing refuses a session and the target has no row. The Atomic Agent import report preserves that reason as skipped/deleted; existing destination rows keep the already here reason. Aggregate imported/skipped counts are unchanged.

W5.1c extends Atomic Agent import disarming to remote MCP servers as well as stdio: all entries arrive disabled, without `approval`, `trust`, `trustedReadOnlyTools` or `local`. The person must review the executable or endpoint and credentials before enabling it. This grants no network consent and imports no setup-share API.

Atomic Agent MCP imports copy inline `env` and transport `headers` values only with `secrets`, like provider keys. Without that option all such values are omitted; preview and execution reports name the omitted keys without their values. Source entries remain unchanged.

Atomic Agent MCP import also discards source `approval`, `trust`, `trustedReadOnlyTools` and `local` assertions before config parsing. The report lists each field actually removed and points to the source config for operator review; it includes no field values.
