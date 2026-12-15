# Configuration defaults and compatibility

Status: current
Owner: src/config/

## Authority

`browser.scenarios.enabled` is additive and unversioned, default `false`, with no
environment override. An absent block preserves the disabled path; malformed
blocks or non-boolean values fail validation. Changes apply on configuration reload. The
switch exposes human TUI commands only and grants no content trust, scope or
browser action approval. [Config tests](../browser-scenarios-config.test.ts).

The additive, unversioned tools.mediaText.enabled defaults to false. Restart
after changing it to show the human-only /media-text command in the terminal.
The command uses local engines and fresh one-shot approval for each file and
for any missing model download. [Config tests](../media-text-config.test.ts).

`USER_CONFIG_DEFAULTS`, `parseUserConfigFile` and `loadConfig` are the current authority for defaults, migration and precedence. The current schema version is 81; documentation-only changes do not bump it. Inspect the source rather than reconstructing defaults from historical rollout phases.

The checked primitive-value snapshots live in [user defaults](user-defaults.md) and [operational/helper defaults](operational-defaults.md). Read only the relevant surface for a defaults change.

Current checked examples: localModels mode=external, thinking=auto, reasoningBudgetTokens=0 (no bound), completionMaxTokens=16384; agent tokenBudget=3000 and maxSteps=25, with task-wide maxSteps=1000/maxDurationMs=7200000 and autoContinue=true. These are different budgets, not a promise that every task ends after 25 steps.

Memory embeddings are off by default; query rewriting, links, evolution, lessons/procedures/consolidation/voting are enabled. Typed notes, reflection segmentation and anySpeaker are disabled. Retention is disabled by default. Environment overrides and migrations can make an existing install differ.

## Cloud model mode migration

Version 81 removes a saved provider `modelMode: "local"` equal to the current shared [provider classification](../model-mode.ts) from files at version 80 or older. Earlier writers saved these automatically, so they cannot establish a local-only image choice. Saved cloud modes remain intact to preserve text behavior. New connections and Fusion setup save a cloud default as on main and omit only the inferred local default. Text resolution itself stays unchanged: exact model override, provider mode, then legacy local; `inherit` restores local text behavior, including on known cloud providers.

Old/unversioned imports remove those redundant local defaults; version 81+ imports preserve saved modes. Non-default provider modes and per-model overrides survive. An old manual local choice identical to the default is indistinguishable from an automatic value and is removed too: select it again after upgrading. Current-version files retain subsequent explicit choices.

If an approved config write lowers a migrated file's version to 80 or less, migration runs again and can remove that same manual local choice. There is no last-seen-version watermark in state. Refusing downgrades is deferred: parsing is currently a pure operation on a portable document, shared by read-only/import/restore paths; a persistent watermark would need a separate cross-process and backup-restore contract. Preserve the current version when changing a migrated file.

The earlier v75 migration still classifies recognized cloud services in older files; its cloud settings remain saved. [Config loading](../config-file.ts) persists migration through its atomic owner-only writer. Missing versions follow the existing current-version rule. [Default migration tests](../provider-mode-defaults.test.ts), [text mode tests](../model-mode.test.ts) and [import tests](../../import/atomic-agent/atomic-agent-importer.test.ts) cover these boundaries.

## Atomic Core default engine migration

Version 77 makes `atomic-core` the default `localModels.managed.engine`. Before it the Atomic Core choice sat behind an opt-in environment variable, so a stored `llama-server` was the written default rather than a decision: for input versions below 77 a missing or `llama-server` engine becomes `atomic-core`. Nothing else in the file changes, including external mode and every other managed field. From version 77 an explicit `llama-server` is honoured, so switching back with `models engine llama-server` survives later loads. An engine string this build does not know is read as the default (see below); a non-string still fails validation. [Local model config tests](../local-models/local-models-config.test.ts) cover the migration.

## Values a newer build wrote

The desktop app and the terminal share one state dir and one `config.json`, and either can be the newer build. An enum-like value this build does not know is not a broken file: it is read as the default (or unset) with one notice per process, kept on disk by a whole-file write as long as the in-memory value is still the one read from it, and refused when typed in `config set`. This covers `localModels.managed.modelId`, `engine` and `backendVariant` (ATO-1239), and `llm.toolTransport`, `llm.runMode.mode`, `llm.runMode.fusion.workerReasoning`, `orchestratorReasoning`, `escalation`, `judge` and `isolation`, provider `modelMode` / `modelModes` values, `agent.compaction.mode`, `agent.tools.search` and `tui.whileBusySubmit` (ATO-1241), and `agent.prompt.compact` (ATO-1330). A key under `llm.runMode.fusion.roles` or `llm.runMode.fusion.roleModels` that is not a role here is skipped the same way; numeric bounds stay strict. A provider entry whose `kind` or `subscriptionCli.cli` is unknown is left out of the parsed config, and every reference to it (active providers, fallback chain, fusion leg pins with their model labels, escalation, judge and role pins, `llm.runMode.fusion.team` members on it, and a team left without a director) reads as unpinned; a whole-file write puts the entry and the references back. A value of the wrong type, and an id that names no provider at all, still fail validation. [Read side](../config-primitives.ts) (`isSetAsideString`), [provider entries](../llm-set-aside-providers.ts), [write side](../keep-set-aside-values.ts).

## Fusion worker reasoning opt-out

`llm.runMode.fusion.workerReasoning: "unbounded"` is additive and unversioned: it lifts the think-block bound a local fusion worker otherwise gets and sends no reasoning effort to a cloud leg. An older build reads it as unset by the rule above, so its local workers are bounded at the default. [Run-mode config tests](../llm-run-mode-config.test.ts) cover it.

`llm.runMode.fusion.team` (issue #37) is additive and unversioned: `directors` (required, non-empty), `workers` and `reviewers` (optional, non-empty when present) hold `"<providerId>:<model>"` members split at the first `:` (the model `default` is the entry's own, for a `subscription-cli` entry only, such as a Codex subscription that names none; any other kind fails validation, issue #71); an unknown provider id, an empty model, surrounding whitespace or CR/LF/NUL/zero-width-space characters in a member (internal model spaces remain valid) or a duplicate within one list fails validation, and `crossFamilyReview` defaults to `true`. `review` (`on`|`off`, issue #38; unset: on when `reviewers` lists any, else `judge` decides; an unknown value reads as unset with a notice) and `reviewPasses` (0, 1 or 2, default 2; anything else fails validation) are kept when members are dropped, as are `watchEveryMinutes` (issue #43; an integer 0 to 60, default 5, 0 turns the watch off) and `watchMaxChecks` (an integer 1 to 10, default 3); anything else fails validation. Without the block nothing changes; with it, `orchestratorProvider` and `workerProvider` name the defaults. Removing a provider drops its members, and the whole team when no director is left. An older build carries the block forward unread as an unknown key of `llm.runMode.fusion`. [Team config tests](../llm-fusion-team-config.test.ts).

`llm.runMode.fusion.project` (issue #39) is additive and unversioned: `fullPlanAboveTasks` (an integer 0 to 1000, default 4) and `fullPlanAboveUsd` (a number 0 to 10000, default 1) pick whether the plan card opens compact or full; a value out of range or of the wrong type, or a block that is not an object, fails validation, and other keys inside it are ignored. Without the block the defaults apply; the brief and plan gates run either way. An older build carries the block forward unread as an unknown key of `llm.runMode.fusion`. [Run-mode config tests](../llm-run-mode-config.test.ts).

## Terminal chat step folding

`tui.showSteps` (boolean) is additive and unversioned: a file without it reads `false`, so a finished turn in the terminal chat folds its tool cards and reasoning into one summary line; `true` keeps every finished turn open, as before. `/steps on|off` writes it. A non-boolean is a validation error. [TUI config tests](../tui-config.test.ts) cover it.

`tui.nextStepSuggestions` (boolean, ATO-1096) is additive and unversioned: a file without it reads `false`, so no next-step call runs after a turn and neither composer shows a suggestion. `true` turns the suggestions on. A non-boolean is a validation error. [TUI config tests](../tui-config.test.ts) cover it.

`tui.language` (`auto`, `en` or `ru`, ATO-571) is additive and unversioned: a file without it reads `auto`, so the terminal UI picks its language from `ATOMIC_AGENT_LANG`, then the system locale, then English. A language name this build does not know (written by a newer one) reads as `auto` with a one-time notice; a non-string is a validation error. [TUI config tests](../tui-config.test.ts) cover it.


## Terminal composer vim mode

`tui.vimMode` (boolean) is additive and unversioned: a file without it reads `false`, so the terminal composer types as before; `true` turns on vim keys there (NORMAL / INSERT). `/vim on|off` writes it. A non-boolean is a validation error. [TUI config tests](../tui-config.test.ts) cover it.

## Terminal chat verbose steps

`tui.verboseSteps` (boolean, ATO-34) is additive and unversioned: a file without it reads `false`, so finished tool cards show no step note, as before; `true` adds one plain line under each. `/verbose on|off` writes it. A non-boolean is a validation error. [TUI config tests](../tui-config.test.ts) cover it.

## Terminal pet

`tui.pet` (boolean, ATO-2513) is additive and unversioned: a file without it reads `false`, so the top bar shows no pet, as before; `true` shows it. `/pet on|off` writes it. A non-boolean is a validation error. [TUI config tests](../tui-config.test.ts) cover it.

## Offline mode

`network.offline` (boolean, ATO-1084) is additive and unversioned: a file without the `network` block reads `false`, which changes nothing. `ATOMIC_AGENT_OFFLINE=1` can only turn it on; `loadConfig` folds it into `config.network.offline`. A non-boolean is a validation error. [Network config tests](../network-config.test.ts) cover it.

## Privacy Shield

`privacy.shield.enabled` (boolean, ATO-599) is additive and unversioned: a file without the `privacy` block reads `false`, which changes nothing. A non-boolean is a validation error. [Privacy config tests](../privacy-config.test.ts) cover it.

## Approval pending notification

`notifications.approvalPending` (`enabled`, `afterMinutes`, `channel`) is additive and unversioned: a file without it reads `enabled: false`, which sends nothing. `afterMinutes` is a whole number from 1 to 1440 and `channel` one of `telegram`, `discord` or `auto`; anything else is a validation error. [Integration config tests](../integration-config.test.ts) cover it.

## Atomic Core backend variant

`localModels.managed.coreBackendVariant` (`auto` or `cpu`) is additive and unversioned: a file without it reads `auto`, Core's recommended build, as before. It is the Atomic Core engine's own key on purpose. `localModels.managed.backendVariant` belongs to the llama-server engine, whose start rescue wrote `cpu` there on any health timeout, including on machines whose GPU build works; files moved to `atomic-core` by version 77 still carry it, and reading it for Core would move them to the slower CPU build. Only Core's own rescue writes `coreBackendVariant: "cpu"`, after the CPU build served a model the GPU build crashed on. [Local model config tests](../local-models/local-models-config.test.ts) and [Core backend variant tests](../../local-llm/core/core-backend-variant.test.ts) cover it.

`localModels.managed.loraAdapters` (ATO-1106) is additive and unversioned: a file without it has no adapters and launches as before, and the parsed config carries no key for it. Load checks only the shape of each entry (absolute `.gguf` path, optional finite `scale`); a missing file fails that model's launch, not the config. [LoRA adapter parser tests](../local-models/lora-adapters-parser.test.ts) cover it.

## Reasoning budget default migration

Version 78 sets the default `localModels.reasoningBudgetTokens` to `0`, no bound, as it was before version 68. At the time llama.cpp's repeat limit clamped the grammar bound to 1,999 characters, so the old default of 1500 tokens was really 499 (until ATO-607, which chains repetitions under the limit and enforces the full budget) and cut thinking models off mid-thought. Every file since version 68 carries the value the schema wrote, so for input versions below 78 a stored value of exactly `1500` is read as that default and becomes `0`. Any other value, including a lower positive bound, is kept, and a missing field takes the new default. From version 78 an explicit `1500` is honoured. [Local model config tests](../local-models/local-models-config.test.ts) cover the migration.

## Outbound HTTP approval migration

Version 79 makes `"writes"` the default `http.approvalMode` again: an `os.http.request` that sends a body (POST) goes through the approval gate, a GET does not. Version 25 had made `"never"` the default, so a model steered by a hostile page or file could send the user's data anywhere without a prompt (ATO-760). Every first run writes the full defaults and the v25 migration rewrote `"writes"` to `"never"`, so a stored `"never"` in a file older than 79 is the schema's value, not a choice: it becomes `"writes"`. `"always"` and `"writes"` are kept and a missing value takes the default. From version 79 an explicit `"never"` is honoured. A GET can still carry data out in its URL. On the approval level ladder a GET asks as `http` (silent from level 3) and, since ATO-1462, a POST asks as `http_write` (silent from level 4); no config value changes for that. [Tool policy config tests](../tool-policy-config.test.ts) cover the migration.

## Per-folder provider constraints

Version 80 adds `projects.constraints`: an absolute folder → `{ "allowedProviders": [...] }`, the provider ids that may receive a request carrying a session's content while the session works in or under that folder ([matcher](../project-constraint-match.ts), [enforcement](../../llm/docs/provider-policy.md)). An older file reads `{}` and keeps `projects.roots` untouched; nothing is constrained until an entry is written. Parsing fails closed ([parser](../project-constraints-config.ts)): a non-object block or entry, a relative or empty folder, a missing or non-list `allowedProviders`, or an empty or non-string id rejects the file instead of quietly lifting a constraint. An empty list is valid and lets no provider serve the folder. An id that names no configured provider is kept with one notice and matches nothing until such a provider exists; `openrouter` is always accepted, since Core-proxied media is checked against it. An optional `allowedEgress` lists the egress classes the folder's tools may use to send content off the machine (`web`, `http`, `browser`, `github`, `git`, `channels`, `mail`, `composio`, `serve`, `mcp:<server>`); absent or empty means none, and a value that is not a list of known classes rejects the file ([enforcement](../../llm/docs/provider-policy.md#egress-allowedegress)). An optional `allowedProviderHosts` (unversioned, additive; issue #60) lists computers on the local network, by host name or IP address without scheme, port or path, that a local provider allowed by id may be reached at; it is stored lower-cased without brackets or a trailing dot, and anything else rejects the file. Absent or empty means a local provider serves the folder only on this machine or at a public host, a behaviour change limited to private-network endpoints: a folder that allowed `local-llama` while its URL pointed at another computer on the LAN is now refused until that host is listed; a public endpoint, or an entry marked `modelMode: "cloud"`, is matched by id as before ([enforcement](../../llm/docs/provider-policy.md#what-is-enforced)). An older build ignores the key with a notice and keeps matching by id. Any other key inside an entry is ignored with a notice naming it and the closest known key (also listed by `atomic-agent doctor`) and, the block being a dictionary branch, kept on disk by a whole-file write; a misspelt `allowedProviders` still rejects the file, since the list is then missing. Folders compare case-insensitively on Windows and macOS (where `realpath` does not restore a path's stored case; on a case-sensitive macOS volume this only widens a constraint) and case-sensitively elsewhere. The constraint lives only in the global `<stateDir>/config.json`, whose writes ask as `trust_config`; there is no project-local file the agent itself could edit or delete. [Constraint config tests](../project-constraints-config.test.ts) and [matcher tests](../project-constraint-match.test.ts) cover it.
## Composio named accounts

`composio.accounts` (list) and `composio.sessionPins` (string or null) are additive and unversioned (ATO-548). A file without them reads an empty list and `null`, so nothing is pinned and Composio keeps picking the most recently connected account for each toolkit, as before. Each entry carries `toolkit`, `alias` (lowercase letters, digits and `-`, up to 32 characters, unique per toolkit), `connectedAccountId` (unique in the list) and `isDefault` (at most one per toolkit); a list that breaks any of these is a validation error. Only defaults become session pins. `sessionPins` records `<sessionId>#<pins>` for the cached session, so a writer that replaces `sessionId` without knowing about pins (an older build, the desktop key check) makes the next boot create a fresh pinned session instead of reusing an unpinned one. [Composio account config tests](../composio-accounts-config.test.ts) cover parsing.

## External llama.cpp URL default

The default `localModels.url` is `http://127.0.0.1:9931`, llama-server's own default port since llama.cpp v0.7.0; it was `http://127.0.0.1:8080` before. This is a default change with no migration and no version bump. Every first run writes the full defaults, so existing files carry `8080` whether or not anyone chose it, and a stored `8080` cannot be told apart from a deliberate pick: the official Docker images and older llama-server builds still listen there. Stored values are therefore kept, and only a file with no `url` takes the new default. The first-run check reads both `9931` and `8080` on the external path as an untouched default, and the unreachable hint names both ports for a loopback URL on either.

## Scalar validation

[config-primitives](../config-primitives.ts) owns the shared scalar validators. The composing schema re-exports the same parser functions and the existing [error class](../config-validation-error.ts); function and error identity are preserved. This module does not load defaults, migrations or the root API.

Numeric strings must parse completely: decimal and exponent forms remain accepted, trailing garbage and unsafe integer strings are rejected. Numeric integer inputs retain the existing different safe-range treatment. The float syntax also accepts leading plus signs, `.5` and `1.`; it is not restricted to JSON lexical syntax. Boolean string aliases are case-insensitive without whitespace trimming; nonempty strings preserve whitespace, including whitespace-only values. Null/undefined handling belongs to the selected parser or domain caller. [load-config](../load-config.ts) intentionally keeps its separate environment fallback/clamping behavior.

## Session rail layout

[session-rail-config](../session-rail-config.ts) validates the stored order and pinned lists independently of session storage. Missing/null blocks or lists produce fresh empty arrays; a present nonobject block or nonarray list is rejected with the existing field-specific error. Nonstring and empty entries are dropped; duplicate ids keep their first position. Whitespace-only strings remain ids at this layer. The composing schema preserves its type/parser exports, defaults and version handling. Actual session existence and stale-id cleanup belong to the TUI persistence/display path.

## Webhook configuration

Webhook map parsing belongs to [webhook-config](../webhook-config.ts); root config exports and assembly remain compatible. Absent/null maps are empty. Normalized entries default to ephemeral mode; named mode requires a sessionId. Optional cleared secrets/session ids/schedules remain absent, while explicit empty strings retain their existing validation errors. Template strings preserve whitespace and accepted webhook names allow letters, digits, underscores and hyphens.

Schedule parsing checks and normalizes at/interval/cron shapes without importing cron-parser or task execution. A positive interval below the execution minimum and a nonempty invalid cron expression can load; [canonical task validation](../../tasks/task-schedule.ts) rejects them when a task is created. Config loading must not acquire dispatch-time policy or resources through this extraction.

## File triggers

`fileTriggers` (ATO-441) is additive and unversioned: a file without it reads `{}`. [file-trigger-config](../file-trigger-config.ts) owns the entry shape. Names follow the webhook rule; `path` must be absolute or start with `~`; `events` defaults to `["add"]`; `debounceMs` (default 1000, at most 600000), `depth` (default 2, at most 8) and `maxFiles` (default 1000, at most 10000) are validated, not clamped. Parsing does no filesystem work: refusing the home directory, its parents or a root, and the watcher caps, belong to the [scheduler](../../scheduler/README.md) when it starts a watcher.

## Shared values and MCP servers

[config-values](../config-values.ts) owns URL validation that returns the original string and nullable string lists without normalization/deduplication. Non-HTTP URL schemes and surrounding URL whitespace retain their existing acceptance/bytes. Null/undefined lists become null, while empty lists remain lists. These are configuration validators, not network/read-scope/SSRF policies.

[mcp-server-config](../mcp-server-config.ts) uses these values and the neutral MCP type/name constants. Existing namespace regex and length bounds remain authoritative, including the current refusal of one-character names. Only absent enabled defaults to true; explicit null is invalid. Null stdio args are omitted, empty args lists/maps are retained, and list order/duplicates/whitespace remain. Env identifiers and RFC header tokens have different key rules; empty string values remain valid. Optional trust is omitted instead of assigning a new default; the same holds for optional `approval` (`ask` / `ask_writes` / `auto`, absent or null omitted, anything else rejected; `ask_writes` skips the prompt only for read-only tools of stdio servers). Optional `enabledTools` / `disabledTools` are lists of non-empty raw tool names; absent or null is omitted (no filter) and an empty `enabledTools` is kept (no tools). Remote env fields remain accepted as before, regardless of client usage. Server parsing performs no connection or environment forwarding; those contracts belong to the MCP client.

Browser sign-in (OAuth) for remote servers adds no config field: a `url` server with no credential header in `headers` signs in through the browser when it answers 401, and the tokens live outside `config.json` in `<stateDir>/mcp-oauth/<name>.json` (see the [MCP client guide](../../mcp/docs/client.md)). A server with an `Authorization` header keeps sending it unchanged.

## Agent execution policies

[agent-execution-config](../agent-execution-config.ts) owns task and provider-wait shapes, fresh default construction and parsing. Root assembly retains the exported mutable USER_CONFIG_DEFAULTS object. Each parser receives its current nested default object explicitly: missing/null blocks return that same reference; present objects produce fresh normalized results using current values. Mutating or replacing nested defaults, or replacing the whole agent block between calls, remains visible to the next parse. No cached nested defaults, clones on absence or freezes are introduced.

Scalar null fields use the existing fallback; explicit false and accepted numeric/boolean strings retain their semantics. A zero maxWaitMs is still rejected even when waiting is disabled. Config does not clamp task.maxSteps to the leg ceiling; that execution policy belongs to the agent loop. Non-array objects retain their existing acceptance, and unknown fields in present policy blocks are discarded. Public root types preserve the same structural fields and existing exported names. Runtime overrides, outage-budget reset and task termination are unchanged.

## Web search and fetch

[web-config](../web-config.ts) owns configuration types, fresh defaults, provider/fallback validation and search/fetch normalization. Root keeps two phases: provider and provider-settings references are prepared before webhook/local-model/LLM validation; remaining search fields normalize after agent/HTTP, followed by fetch. This order determines the first reported error when several inputs are invalid. A single early whole-web parser would change that contract.

Each fallback expression reads current defaults through an explicit lookup, preserving short-circuiting and within-call default replacement. Search/fetch output and nested provider settings remain fresh. Missing searxng.instanceUrl becomes null independently of its default. Repeated getter reads and permissive field lookup are preserved: primitive, array and class blocks without relevant fields can still normalize to defaults. Direct fallback parsing distinguishes undefined from null; whole-file null uses the default and an explicit empty list suppresses fallback.

Endpoint and API-key-env strings retain nonempty-string validation, including whitespace and non-URL values. Disabled search still validates its configuration. No new timeout/retry cross-field constraints, provider construction, credential lookup, network operation or cache persistence occur during parsing. Runtime search orchestration, fetch retries/SSRF checks and configless fetch defaults remain with their existing tool owners.

## Memory configuration

[Memory configuration](../memory/README.md) owns all stored memory policy blocks, with separate ordered runtime/user types, fresh default construction and parsing. Root keeps overall version acceptance and early/late assembly positions. Preparation retains raw subblock references without validation; normalization stays after session retention/tracing and before vision/frontend settings. Current defaults are looked up per expression, preserving short-circuiting, within-call replacements and repeated reads.

Seven feature flags retain pre-v22 forcing to enabled, even for explicit false or malformed flags; their current-default arguments are still evaluated before the helper. From v22 they validate the supplied value or default. Other enabled fields retain their own policy. Three sub-call timeouts use the unchanged [shared migration helper](../subcall-timeout-migration.ts): exact historical defaults in pre-v65 files adopt current defaults, while different operator pins remain. Scalar validation precedes that migration, and the existing repeated current-default lookups remain.

Outputs and nested objects are fresh. Permissive field lookup, discarded unknown nested fields, null/list behavior and current positive/nonnegative/ratio bounds are unchanged; profile.maxEntries still rejects zero. Disabled subsystems validate their other fields. No new weight normalization, capacity clamp, storage operation, provider call or prompt change occurs during config parsing.

## Local model configuration

[Local model configuration](../local-models/README.md) owns types, fresh defaults, validators and domain migrations. Root keeps whole-file acceptance and the LLM-provider assembly seam. Early validation proceeds through same-file custom models, managed settings, embedding port before enabled, downloads, mode and URL. Completion/template/thinking/reasoning fields normalize after provider composition. Combining those phases changes error precedence and is not a mechanical extraction.

Current defaults are read separately at each old fallback expression, retaining short-circuiting and within-call nested/whole-default replacements. Pre-v41 auto-update returns true without reading a default, including malformed supplied values. Explicit parallel auto also bypasses defaults; only the historical pre-v63 pinned value follows its existing migration. Tensor split/custom-model arrays ignore mutated defaults, and absent embedding URL uses the validated embedding port. Unknown nonempty embedding model IDs remain accepted; managed IDs use the catalog or parsed same-file custom definitions.

User/runtime shapes remain separate. Outputs/default factories have fresh nested objects and arrays. Disabled/external modes still validate all settings; positive ports retain their current bounds, URLs retain general scheme acceptance, and Hugging Face normalization retains path prefixes. No new network/process/filesystem operation, trimming policy, migration or default is introduced. Environment precedence, catalog publication after loading and live server ownership stay with their existing owners.

Custom model entries accept `localPath` (v76): an absolute `.gguf` path added from disk, launched in place and never downloaded or deleted. An entry without it whose `huggingFaceUrl` is a `file:` URL naming an absolute `.gguf` takes the path back from that URL, because an older build rewriting the list drops `localPath` but keeps the URL. Whether the file still exists is checked at launch, not at parse time.

## Frontend, channel and integration settings

[TUI, channel and integration owners](frontend-integration.md) retain late normalization and separate resource ownership. TUI helpers capture onboarding/notify defaults once on entry, after evaluating their raw arguments; absent/null returns a fresh spread while present blocks retain validation. Root keeps the existing one-argument wrappers. Outer fallback expressions continue reading current defaults separately; raw notification downloads retain their early captured reference.

Discord's present owner list wins over the legacy scalar regardless of file version, including an explicit empty list; only the scalar is trimmed. Telegram numeric strings retain Number conversion. Swarm retains duplicate-id/token checks, sparse array behavior and owner-before-enabled validation. Missing owner/unit arrays ignore mutated default arrays. Mail and Composio nullable cached fields have no new default fallback, format validation or service operation. Download channel direct-null and whole-file default fallback remain distinct; Git parsing leaves execution/approval policy to tools.

## Writes and credentials

Preserve validation of provider/model pins and run mode. Writes that change user config must reset the cache as required by the existing API. Credential storage uses owner-only files and platform-specific ACL handling: `.env` and `config.json` are 0600 on POSIX, and on Windows both get a current-user-only ACL through [windows-acl.ts](../windows-acl.ts) (best effort; a failure leaves the inherited ACL and never fails the write). Opt-in OS keychain (ATO-474): `atomic-agent config secrets keychain` records the choice and the held key names (never values) in owner-only `<stateDir>/secrets-store.json`; [dotenv-writer](../dotenv-writer.ts) then sends `*_KEY`/`*_TOKEN`/`*_SECRET`/`*_PASSWORD` names to the keychain ([secret-store](../secret-store.ts), service `atomic-agent`, account = env var name) and [load-dotenv](../load-dotenv.ts) applies them after `.env`, which wins. No file means `.env` mode, the default. The first keychain failure in a process is reported once and every later read/write of that process uses `.env`; on Linux only the Secret Service is used, never the non-persistent kernel keyring. Missing optional credentials and required credentials have different behavior.

The reserved names `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` and `AIMLAPI_API_KEY` are restricted to their vendor's official HTTPS origin or literal loopback. The same rule applies to `apiKeyEnvVar` saved by presets and to `extraApiKeyEnvVars`, regardless of the name's case. For a gateway, configure an explicit `apiKey` or set `apiKeyEnvVar` to a distinct name such as `MY_GATEWAY_API_KEY`. OpenAI environment variables remain limited to the OpenAI API or loopback. The reserved-key loopback destinations are `localhost`, IPv4 `127.0.0.0/8`, IPv6 `[::1]` and IPv4-mapped addresses in `127.0.0.0/8`, such as `[::ffff:127.0.0.1]`. A trailing dot makes `localhost.` a DNS name for this check. Addresses such as `0.0.0.0`, `::` and `*.localhost` can describe local services for readiness purposes without authorizing that credential.

## Keys from a newer build

The desktop app and the terminal agent share one `config.json`, so an older build often saves a file a newer build wrote. The parse keeps unknown top-level blocks and drops unknown keys inside known blocks; `writeUserConfigFileSync` then reads the file on disk and puts back the keys it does not know inside fixed blocks, while known keys always come from the data being written, even when absent. Dictionaries (`webhooks`, `fileTriggers`, `channels`, `projects.constraints`, `mcp.servers`, `llm.providers`, `llm.runMode.agentProfiles`, `tracing.otel.headers`), arrays and everything inside list entries are whole values from that data, so a removed server or provider stays removed. [config-shape.ts](../config-shape.ts) lists which blocks are fixed and which are dictionaries, plus known keys outside the defaults (`llm` with its fixed blocks `llm.fallback`, `llm.runMode` and `llm.runMode.fusion`, and the retired `telemetry`, `agent.approvalRequired` and `discord.ownerUserId`); its test fails when a new block in the defaults is in neither list, and the `llm` key lists are typed against their config types, so a new field there does not compile until it is listed. Other nodes inside `llm` (`openrouter`, `fusion.roles`, `fusion.taskTree`, `fusion.team`) are whole values and follow the parse.

## Sources and tests

- [Defaults/parser](../config-schema.ts), [precedence](../load-config.ts), [file writes](../config-file.ts), [unknown-key carry](../carry-unknown-config-keys.ts), [cache](../config-cache.ts), [owner-only files](../owner-only-file.ts).
- [Schema tests](../config-schema.test.ts), [LLM config](../llm-config.test.ts), [run-mode config](../llm-run-mode-config.test.ts).

## Execution and resource policies

[Concrete owners](execution-resource.md) separate full agent, outbound HTTP, project/shell/vision, skills, retention and tracing configuration from execution. Root retains version history and ordered assembly, including the early telemetry/tracing merge. Explicit default callbacks preserve conditional scalar reads, eager policy/retention arguments and captured ClawHub defaults. Read the linked guide before changing those mechanisms; moving settings does not grant broader tool access or change resource lifetime.

## Agent profiles in settings

The optional additive llm.runMode.agentProfiles map stores person-authored profiles. Parsing is separate from runtime loading; no version bump is needed. Invalid entries are skipped with one notice naming the path; other entries load. Skipped disk entries survive unrelated whole-file saves unless the save replaces the key or its normalized name. Valid entries removed by the person stay removed. A non-object block fails validation. Unknown entry fields are ignored as in file frontmatter.

### Mixed builds and unversioned files

A build predating this vision import can append an automatic `modelMode: "local"` while preserving an already-v81 file version. Without origin metadata, that setting is indistinguishable from a current user choice: this build retains it and refuses remote images. This is an acknowledged mixed desktop/CLI or downgrade limitation. Remove that provider default with `inherit` to restore inferred local text behavior without the explicit image restriction; new writers omit automatic local values. Origin tracking is deferred rather than silently discarding current explicit choices.

Direct parsing of a file without `version` treats it as the current version, as on main. An explicit local setting there is retained. Import of an unversioned external source deliberately uses the conservative old-source rule and removes a redundant local default; version 81+ imports retain it. This difference is intentional and does not change text-mode resolution.
