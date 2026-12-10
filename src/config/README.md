# Configuration and compatibility

Status: current
Owner: src/config/

This area owns configuration and compatibility. Read [AGENTS.md](AGENTS.md) before changing it.

The `.env` loader retains an in-memory masking-only snapshot of excluded owner values, refreshed per validated file read and included by the shared knownSecretsFromEnv catalog for every consumer, including durable-memory admission, step persistence, reports, notifications, verification and exports, as well as tool compression before summary cuts. It does not enable server-lifetime trace policy or export the value to children. The `.env` loader deliberately skips `ATOMIC_AGENT_API_KEY`: the serve owner credential is launch-only and must not be reintroduced into the parent or child environment when config is loaded again. The keychain loader never exports legacy entries of this name: outside serve it reads them into a masking-only snapshot, while an active serve registration prevents even reading the value. Its name-only warning is shown once per process across reloads/instances; migration and keychain writes leave this launch-only entry in `.env`. Live provider/integration/swarm updates cannot mirror it into the environment. A key in `.env` alone does not select the serve bearer; use an explicit launch input or the persisted `serve-api.key` instead.

Configured owner snapshots (dotenv and legacy keychain) use the same minimum length and usable-value rules as inferred environment secrets after trimming surrounding whitespace, so padding from echo or quoted dotenv entries is not part of the masking value. Empty or whitespace-only entries emit no weak-value notice and do not consume that notice. Weak/placeholder entries are excluded, with one name-only warning per process shared across sources and reloads. Snapshots use ordinary inferred-value substring matching, including usable 8-to-15-character values embedded in identifiers. This does not weaken masking of an explicitly registered active serve credential.

Explicit empty llm.runMode.agentProfiles tool lists are preserved rather than treated as an absent key. Profile admission rejects them with a visible warning and reserves the profile name; omitting tools remains the separate choice to inherit the worker ceiling.

File trigger creation, edits and configuration saves strictly validate the optional session ID before replacing the saved file. When reading an existing file, only triggers with invalid IDs such as `compaction/Y` are discarded, with one diagnostic per file and rejected set per process. Other settings and valid triggers such as `codex:Y` still load. Pure reads preserve the original bytes and snapshot hash; migration saves the usable configuration. This avoids blocking startup or repeating a task-creation error on every event.

## Entry points

- [config-schema.ts](config-schema.ts)
- [config-primitives.ts](config-primitives.ts)
- [config-values.ts](config-values.ts)
- [agent-execution-config.ts](agent-execution-config.ts)
- [full agent policy](agent/README.md)
- [http-config.ts](http-config.ts)
- [tool-config.ts](tool-config.ts)
- [project-constraints-config.ts](project-constraints-config.ts) and [project-constraint-match.ts](project-constraint-match.ts): `projects.constraints` (v80), parsed fail closed, and `resolveProjectConstraint(config, workingDir)` → `ProviderPolicy | undefined` (`{ key, allowedProviders, allowedEgress, allowedProviderHosts, matchedDir, allows(id), allowsEgress(class) }`), `hasProjectConstraints`, the stamp helpers for fusion workers, `EGRESS_CLASSES`, and `projectConstraintNotices` (unknown keys and providers, shared by load and doctor); enforcement is [provider policy](../llm/docs/provider-policy.md)
- [skills-config.ts](skills-config.ts)
- [session-retention-config.ts](session-retention-config.ts)
- [tracing-config.ts](tracing-config.ts)
- [web-config.ts](web-config.ts)
- [memory configuration](memory/README.md)
- [local model configuration](local-models/README.md)
- [tui-config.ts](tui-config.ts)
- [channel-config.ts](channel-config.ts)
- [integration-config.ts](integration-config.ts), [composio-accounts-config.ts](composio-accounts-config.ts)
- [session-rail-config.ts](session-rail-config.ts)
- [webhook-config.ts](webhook-config.ts)
- [email-trigger-config.ts](email-trigger-config.ts)
- [load-config.ts](load-config.ts)
- [secret-store.ts](secret-store.ts) and [secrets-migration.ts](secrets-migration.ts): opt-in OS keychain for saved keys (see [compatibility](docs/compatibility.md))
- [config-file.ts](config-file.ts)
- [config-shape.ts](config-shape.ts)
- [carry-unknown-config-keys.ts](carry-unknown-config-keys.ts)
- [keep-set-aside-values.ts](keep-set-aside-values.ts)
- [config-cache.ts](config-cache.ts): `withFreshConfig` reads the current file for one asynchronous operation. It keeps the boot-time dotenv values and leaves the cached config, global registries and files alone.
- [llm-config.ts](llm-config.ts)
- [llm-set-aside-providers.ts](llm-set-aside-providers.ts)
- [llm-provider-commands.ts](llm-provider-commands.ts)
- [resolve-llm-api-key.ts](resolve-llm-api-key.ts): provider key resolution; `OPENAI_API_KEY` and `ATOMIC_AGENT_OPENAI_API_KEY` go only to OpenAI or literal loopback, including named and extra variables. The compat fallback keeps the fork’s transport and network restrictions. Source diagnostics and malformed-key rejection are preserved, with no DNS lookup (classifier: [local-server-url.ts](../llm/provider/openai/local-server-url.ts); user rule in the root README, "Configuration and secrets")
- [fusion-setup-commands.ts](fusion-setup-commands.ts): the one validated write behind `setup fusion`
- [mcp-server-commands.ts](mcp-server-commands.ts)
- [mcp-server-config.ts](mcp-server-config.ts)

## Ownership and dependencies

`llm.runMode.fusion.measuredRouting` is an additive, unversioned opt-in object: `enabled` defaults to false, `minSamples` to 8 (3–1000), and `days` to 30 (1–365). Parsing and whole-file writes preserve an explicit disable. Resolution omits the policy unless enabled; [worker routing](../tools/fusion/README.md#measured-routing-opt-in) owns evidence selection and admission behavior.

config-schema owns whole-file assembly, version acceptance and compatible public exports; domain owners supply field types, defaults and normalization. load-config owns environment precedence. llm-config and llm-run-mode-config own the separate provider/model and fusion surfaces ([llm-fusion-team-config.ts](llm-fusion-team-config.ts) owns `llm.runMode.fusion.team`). File/credential helpers own persistence and permissions: [owner-only-file.ts](owner-only-file.ts) and the `.env` writer replace files by tmp + rename, fsyncing the tmp file first (EINVAL/ENOTSUP/EOPNOTSUPP mean "not supported" and are skipped; any other failure removes the tmp file, which may hold secrets) and the directory after (best effort, [durable-write.ts](durable-write.ts)), retrying a Windows rename briefly (under 200ms) on the EPERM/EBUSY/EACCES of a file another process holds open; the `.env` loader lets the shell win except for a secret variable (`*_API_KEY`, `*_TOKEN`, `*_SECRET`) whose shell value is malformed ([api-key-shape.ts](api-key-shape.ts): a placeholder such as `...`, whitespace inside, or a cloud vendor key under 20 characters) while the file's is well formed: the file's value is used, warned once by name and length; the provider key resolver never sends a placeholder (no length rule there) and reports the key missing instead; the loader takes quoted values verbatim (no escapes, as npm dotenv) and the writer picks a quote style that needs none; it decodes the file by its BOM (UTF-16LE `FF FE`, as Windows PowerShell 5.1 `>`/`Out-File` writes, UTF-16BE `FE FF`, UTF-8 `EF BB BF`; without a BOM, NULs all on odd or all on even bytes read as UTF-16LE/BE; else UTF-8) and, when the text still holds NUL bytes, loads the lines without them and warns once to save it as UTF-8; the writer decodes the same way and writes the file back as UTF-8; the cache makes config changes visible to callers. Provider commands own persistence shared by channels and TUI; MCP server commands own add/remove/enable persistence shared by HTTP and TUI; they preserve validation, credential permissions and cache reset. Live runtime switching belongs to callers. Consumers depend on validated values rather than reconstructing defaults.

config-primitives owns scalar coercion and validation and imports only the existing ConfigValidationError owner. config-schema deliberately keeps its nine previous scalar parser exports for compatibility; coercers are available only from their concrete owner. The primitive module must not import the composing schema or config/index. New internal scalar consumers can use this owner; defaults, domain-specific validation and version-dependent migration remain in their existing modules.

session-rail-config owns the stored session order/pinning type and parser. It depends only on the existing validation error, without loading defaults or sessions. config-schema keeps compatible type/parser exports and assembles the whole file. Filtering stale ids, persistence and display order belong to [the TUI rail](../tui/session-rail/README.md).

webhook-config owns webhook map normalization, session-mode requirements and schedule shapes; email-trigger-config owns the `email` block of a binding with `source: "atomic-mail"` (sender allow-list, poll interval, reply flag, `trustFromHeader`), run by the [mail trigger](../atomic-mail/README.md). It uses scalar/error owners and the TaskSchedule type without loading task execution or HTTP. config-schema keeps compatible type/parser exports; the [HTTP webhook route](../http/route-webhooks.ts) materializes tasks and [task scheduling](../tasks/task-schedule.ts) owns canonical execution-time validation.

config-values owns shared URL, trimmed nullable-string and nullable-string-list validation. mcp-server-config owns server name/enabled/trust and stdio/HTTP/SSE transport normalization, using values/primitives/error and [neutral MCP types](../mcp/mcp-types.ts). config-schema keeps compatible parser exports and whole-file/default assembly; MCP commands and import consumers continue using that API. Parsing performs no connection/process/file operation and does not derive resource trust defaults; the manager/client retain execution and lifetime ownership.

agent-execution-config owns task ceilings/continuation and provider-outage waiting types, default factories and parsing. The composing schema creates its exported mutable defaults once and passes the current nested objects at each parse call. The domain imports only scalar/error owners; it does not read global config or execute the agent loop. Missing blocks retain the default object reference; present blocks normalize into fresh objects.

web-config owns search/fetch types, default factories and validation. Search preparation validates the provider at the existing early point; remaining search fields and fetch are normalized later during whole-config assembly. Explicit default lookups retain mutable-default behavior and validation order. The module depends only on scalar/error owners; search providers, caches, page retrieval and transport guards remain tool operations. Root preserves the existing public types/parser exports.

memory/ owns the full stored memory policy with separate types/default/parser modules. Root schema keeps whole-file assembly and public gate-mode exports; the domain retains early raw-reference preparation, late validation and v22/v65 compatibility through explicit default lookups. Durable stores, retrieval/formation and provider lifetimes remain memory/runtime responsibilities.

local-models/ owns separate runtime/user types, fresh default construction and two-phase parsing. Root preserves compatible types/functions and composes LLM providers between early managed/embedding/download preparation and late completion/template/thinking validation. Defaults are explicit per-expression lookups; version helpers retain conditional reads. Concrete catalog/backend/constants remain dependencies, while process, download and environment ownership stays outside config.

tui-config owns appearance/input/onboarding/terminal notification settings; channel-config owns Telegram/Discord/swarm; integration-config owns download notifications/mail/Git/Composio settings. All use explicit defaults and retain their old late positions. Root keeps the two one-argument default-dependent TUI parser wrappers; pure helpers/types are compatible re-exports. Read [their shared guide](docs/frontend-integration.md) for captured-default, retained-reference and migration seams. Connection, delivery, secrets and UI behavior remain with runtime/frontend owners.

agent/ owns the full agent runtime/user policy around the existing execution leaf. http-config owns outbound HTTP; tool-config supplies separate projects/shell/vision slots; skills-config, session-retention-config and tracing-config own their resource settings. Root keeps early references/legacy trace preparation and original late order; its one-argument ClawHub wrapper passes captured defaults explicitly. Read [execution/resource configuration](docs/execution-resource.md) for eager reads, migration and lifetime boundaries.

## Task-specific reading

Read [compatibility](docs/compatibility.md) for schema/default/migration changes; [user defaults](docs/user-defaults.md) and [operational defaults](docs/operational-defaults.md) contain checked values. The user-facing [settings reference](../../docs/user/settings-reference.md) is generated from the JSDoc on `UserConfigFile` and the env table in [env-settings.ts](env-settings.ts) by `npx tsx scripts/gen-settings-reference.ts`; a key or comment change needs a regeneration, which the reference tests enforce. Keys with no default (the `llm` block, `projects.constraints.*`, `webhooks.*`) come from a walk of the type, and every key needs a JSDoc description or the check fails. A new environment variable goes into env-settings.ts. Read ../approval/AGENTS.md for approval settings.

[Model behavior mode](../llm/docs/model-mode.md) documents the unchanged legacy-local text fallback, per-model overrides and separate vision admission. [model-mode-commands.ts](model-mode-commands.ts) owns manual changes and cache invalidation for this setting. [Provider commands](llm-provider-commands.ts) retain main's inferred cloud default for new connections, omit only inferred local defaults, and save explicit choices; migration removes old automatic local choices through [model-mode.ts](model-mode.ts), preserving saved cloud text policies. After migration, updates preserve omitted policy fields without reclassifying entries.

## Validation

`npx vitest run src/config`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

The B4a import of upstream #1671 is deferred: a marked child can read/delete a saved key and the argv guard is not a non-grantable trust decision. Secret value CLI commands and /api/secrets routes remain unavailable. [Review and reopening requirements](../../docs/reviews/b4a-1671.md).

[Project instruction paths](project-instruction-paths.ts) owns the shared root/foreign instruction names, Cursor rules directory, project subagent-profile directories and platform case key. Discovery and export write protection consume these same definitions.

C2b keeps upstream #1606 deferred: ATOMIC_AGENT_NEXT_STEP_URL, ATOMIC_AGENT_NEXT_STEP_MODEL and ATOMIC_AGENT_NEXT_STEP_API_KEY are not supported settings. Suggestions continue through the configured model; a separate endpoint requires the same provider policy, privacy and credential controls. [Candidate evidence and reopening tests](../../docs/reviews/c2b-next-step-endpoint.md).

C1c adds the optional person-authored llm.runMode.agentProfiles dictionary. Shape parsing normalizes names, reports invalid entries and preserves skipped disk entries during unrelated saves. Runtime loading is a separate slice; accepting configuration does not authorize tools or providers. config.json remains protected from agent children.


`tools.apps.enabled` is a persisted opt-in, default `false`, with no environment
override. Restart to rebuild the app tool catalog and optional sidecar `app_open`
route. It grants neither filesystem read scope nor HTML execution: notes memory,
non-incognito admission and the existing approval gates remain required. See the
[app contracts](../tools/app/README.md#opt-in-catalog-and-isolated-ui-preview-2047-sw5).
