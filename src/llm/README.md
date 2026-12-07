# Inference protocols and model profiles

Status: current
Owner: src/llm/

The setup contract probe permits one temperature repair per rung (forced, auto and control), at most six physical requests across the three rungs. A learned field prohibition normally removes temperature from later rungs; contradictory fixed-value refusals can still require a repair on another rung. This differs from the key check's global allowance of one temperature resend across its three-request cap. Each physical probe request repeats admission and shares the supplied budget.

This area owns inference protocols and model profiles. Read [AGENTS.md](AGENTS.md) before changing it.

Subscription runner environments append known Node/toolchain folders after the inherited PATH and absolute CLI folder on macOS/Linux; Windows keeps its existing lookup. Only PATH is taken from the toolchain helper, while the finite vendor filter, explicit adapter identity, configuration roots, CA bundles and telemetry opt-outs remain in force. Missing-CLI advice names the platform installer and binPath; no install or login is executed. Exit 127 remains reportable with a fixed reason. See [W15.3a evidence](../../docs/reviews/w153a-cli-path.md).

Subscription CLI completions run an advisory `--version` probe before their first turn, through the same binary and filtered runner as inference. The shared probe has a 3 s ceiling and cancels its child at that deadline; missing, slow or unreadable versions remain unknown. No login, refresh, installation or update is performed. The process-lifetime cache is partitioned by CLI, binary, working directory and platform, retains only normalized version metadata, and is reset by restarting the agent after changing an installed binary. A canceled caller stops waiting without canceling another caller's shared probe. Dispatch rechecks cancellation and offline mode after the wait. See [W15.3 evidence](../../docs/reviews/w153-cli-version-probe.md).

A subscription CLI stream that exits successfully without its final result raises a typed `no_result_envelope` failure with exit code zero and adapter-specific retry and update advice. The diagnostic uses the configured adapter and only vendor-identified version evidence. An aborted stream keeps its cancellation, and a process or adapter error retains its existing diagnosis. No partial stream content or binary path enters the new error. [Reporting contract](../error-reporting/README.md).

In managed mode, when the agent can establish that its chat engine is gone on the managed port, requests carry no API key, including `localModels.apiKey`. To connect an independently started llama-server with a key configured by the operator, select external mode. Sharing the managed port does not establish ownership, and a foreign 401 never authorizes a key refresh or authenticated retry.

The provider registry keeps defensive construction-entry snapshots and exposes credential-free identity fields only after a successful build or replacement. Measured Fusion routing compares those loaded fields with current configuration. `LlamaServerProvider.textRequestBaseUrl` instead reads the actual shared text client's effective base (its pinned override or current local URL); its vision entry URL is separate. Together with the tracked `chatModelId`, this supports known managed-local history without claiming remote served-weight attestation.

The repeated-empty reporting predicate recognizes only two consecutive native-tools initial empty failures. It stops at the first canonical failure, so an older model empty cannot suppress a new transport, grammar or tool error. Runtime uses it only on external error reporting; retry counts, local traces and event delivery do not change.

## Entry points

- [provider/completion-boundary.ts](provider/completion-boundary.ts): internal request-local clock capture before local accounting; private prompt-event capability, never provider metadata or serialized payload.
- [model-profile.ts](model-profile.ts)
- [profile-invariants.ts](profile-invariants.ts)
- [server-template-policy.ts](server-template-policy.ts)
- [llama-server-client.ts](llama-server-client.ts)
- [dry-sampler.ts](dry-sampler.ts): the opt-in DRY anti-repeat fields for `/completion` (`localModels.drySampler`)
- `localModels.modelSampling` defaults to off. Each physical text request may use bounded GGUF sampling values when the verified managed Atomic Core listener records the same catalog file identity observed before and after a fresh load. Prior records or changed weights use the ordinary settings until a fresh load records that file. Core exposes a pathname here, so the surrounding checks cannot inspect the process mapping itself. An explicit request setting wins, then a configured environment value, then the model value, then the existing default. The sampler reads no sibling file and leaves external servers, legacy listeners, embedding, prompt framing and routing outside this feature.
- [slot-manager.ts](slot-manager.ts)
- [toolcall-bench/](toolcall-bench/index.ts): the fixed tool-call reliability prompts, their scoring, and asking one question to several models, and the model council stages for answering, peer ranking, Agree / Disagree / Unique and chairman synthesis (`models toolcall-bench`, `models ask`, `models council`)
- [transport-deadlines.ts](transport-deadlines.ts) and [offline-network.ts](offline-network.ts): the process-wide HTTP pool and the offline-mode kill switch composed into it ([offline mode](docs/offline-network.md), ATO-1084)
- [openai-privacy-shield.ts](provider/openai/openai-privacy-shield.ts): Privacy Shield on the cloud wire (ATO-1081). Every covered cloud provider is an `OpenAiProvider`; for protected requests its body `messages` go out masked by the session vault and the reply, reasoning and tool-call arguments come back unmasked, streamed chunks included. Auto skips local-looking endpoints. A provider override of `on` protects a gateway that forwards to the cloud ([privacy shield](../privacy/README.md)).

## Ownership and dependencies

Model profiles connect prompt framing, grammar and streamed parsing. Provider adapters own transport-specific request/response formats; fallback owns per-session provider stickiness and probes. SlotManager coordinates local inference resources while runtime owns wiring. Inspect provider/openai for strict or tagged schema changes and grammar for constrained local decoding.

## Task-specific reading

Read docs/profiles.md for framing/grammar and docs/fallback.md for reliability; provider/openai tests for wire/schema changes.

Read [subscription OAuth primitives](provider/subscription-oauth/README.md) before wiring any subscription sign-in; they are not used by a provider yet.

Read [model behavior mode](docs/model-mode.md) for the explicit local/cloud policy flag, configuration precedence, per-turn lifetime and full cloud context. Native message IDs remain stable across checkpoints; the final OpenAI body checks messages, schemas and output reserve against a known cloud window before sending.

Read [the native Anthropic provider](docs/anthropic-messages.md) for the `anthropic` kind (`POST /v1/messages`): why it is raw HTTP over the shared transport, the request/response mapping, prompt caching, effort and the migration of old preset entries.

Read [per-folder provider constraints](docs/provider-policy.md) for `projects.constraints` enforcement: the AsyncLocalStorage policy frame (`runWithProviderPolicy`, `currentProviderPolicy`), `ProviderNotAllowedError` / `isProviderNotAllowed`, the guard the registry puts on every provider and how the fallback chain skips disallowed links.

Read [router/README.md](router/README.md) for the opt-in rule-based model router (`llm.router`, ATO-483): it puts a provider first in a turn's fallback chain by request features and stays silent under the local run mode, Fusion or a pinned turn.

A provider rejection that identifies an invalid sampling setting stops failover and names the setting to correct. Network failures and HTTP 5xx still follow the configured fallback policy. Fusion workers keep the provider and model pinned to their turn. See [provider fallback](docs/fallback.md).

## Validation

For one- and two-character provider credentials, `token <key> <status>` and `tokens <key> <status>` are redacted. The exact case-insensitive auxiliary exceptions are `is` and `be`, so ordinary wording such as `token is expired` stays readable. Other short keys, including `a`, `an`, `to`, `no`, `in`, `on`, `by` and `of`, remain redacted in those status contexts. Keys of three or more characters have no function-word exception.

Provider diagnostic redaction decodes escapes inside double-quoted JSON strings. If a decoded string still contains JSON solidus, Unicode or backslash escapes, matching uses up to three additional linear decoding passes while preserving the original source bytes around masked credentials.

Known limitations include literal escapes outside JSON strings, such as `Unauthorized\napi_key: k`, and Python's single-quoted repr format, such as `{'error': {'message': 'api_key:\tk'}}`. Credential contexts depending on those escaped separators can remain unrecognized; neither form is treated as JSON.

Residual decoding inside JSON strings does not recognize every escaped separator either: with key `k`, the diagnostic preview of `{"note":"api_key:\\tk","raw":"\\u006b"}` leaves the key in `note` visible. Before the decoding optimization in `4c129296b` (#345), the unrelated `raw` field incidentally caused that key to be masked in the preview; omitting `raw` already left it visible. That inconsistent masking is not a supported guarantee.

Native-message shape recovery reads only the first 300 raw body characters, before credential redaction, preserving the historical diagnostic window. A later role/message marker cannot switch a session permanently to flat messages. Other HTTP classifiers retain the bounded full error body (up to 64 KiB) for structured validation evidence; their decisions stay private and diagnostics are redacted.

`npx vitest run src/llm`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

The B4b direct ChatGPT/Copilot OAuth chain (#1578/#1579/#1707) is deferred: the candidate token store permits marked-child reads/deletes and its paths are absent from the fork protection inventories. Existing subscription CLI seats and unwired generic OAuth primitives are unchanged. [Review and reopening requirements](../../docs/reviews/b4b-subscription-signin.md).

B7a3 reads Google array-form error bodies and status alongside the fork's param field. This preserves invalid-sampling failover behavior; only closed-vocabulary refusal details reach reporting. [Review](../../docs/reviews/b7a3-provider-refusals.md).

Local provider errors retain their parsed type for local handling. External refusal reports admit only the [closed type vocabulary](../error-reporting/README.md); including the reviewed fixed literals `exceed_context_size_error`, `unavailable_error`, `not_supported_error` and `insufficient_quota`. Arbitrary provider types stay local.

C2b keeps upstream #1606 deferred: ATOMIC_AGENT_NEXT_STEP_URL, ATOMIC_AGENT_NEXT_STEP_MODEL and ATOMIC_AGENT_NEXT_STEP_API_KEY are not supported settings. Suggestions continue through the configured model; a separate endpoint requires the same provider policy, privacy and credential controls. [Candidate evidence and reopening tests](../../docs/reviews/c2b-next-step-endpoint.md).

W4.2 auxiliary temperature resends preserve provider, endpoint, native wire and budget. Image/audio sends recheck admission and offline mode; each describe attempt masks and restores with its own fresh Privacy Shield archive. Key/contract probes retain synthetic prompts and explicit request caps. OpenAI/Azure unsupported-value and structured temperature refusals work with free deployment names in unary and streaming calls; prompt echoes never authorize repair. Classification precedes credential redaction, and one/two-character keys are hidden only in credential-labelled contexts so diagnostic numbers stay readable. See [verification](../../docs/reviews/w42-choice-retry.md) and [compatibility follow-up](../../docs/reviews/w42-review3.md).

Provider key helpers run with a filtered environment built for each invocation and the agent tool-child marker. Other provider keys and sensitive ATOMIC_AGENT variables are excluded; password-manager sessions and explicitly named cloud CLI sign-ins remain. Helper failures contain fixed diagnostics, without command text, provider labels or raw error codes. This does not isolate a helper from files the OS permits it to read.

Subscription CLI processes use a separate explicit operating-environment allowlist in [cli-child-env.ts](provider/subscription-cli/cli-child-env.ts): PATH and Windows executable lookup, home/configuration and temporary directories, locale, terminal settings and HTTP_PROXY/HTTPS_PROXY/ALL_PROXY/NO_PROXY (case-insensitive). Required tool-child and policy metadata is added independently. A trusted adapter identity, passed through status, completion and streaming, may restore only its own subscription authentication: Claude receives CLAUDE_CODE_OAUTH_TOKEN for claude setup-token; Codex and unspecified executables do not receive it. AWS_SESSION_TOKEN, AWS_SECRET_ACCESS_KEY, AZURE_CLIENT_SECRET, VAULT_TOKEN, OP_SESSION_* and BW_SESSION are excluded from vendor CLIs, along with other helper sign-ins and arbitrary environment variables. Key helpers retain their separate named sign-in passthrough and never receive the Claude token exception. Explicit billing exclusions, configured credential names and exact-value credential aliases still win.

Authenticated proxies, including HTTPS_PROXY with URL userinfo, are supported only in the vendor CLI's named proxy variables so it can reach the provider. A proxy without an explicit scheme is parsed using http:// while its original spelling is retained for the CLI. Decoded username, password, hostname, path and query content is checked against blocked credential values: an excluded key hidden in any of those fields is not admitted. Hostname matching respects DNS case folding. NO_PROXY retains its destination list with userinfo removed. Other admitted values cannot carry URL userinfo, and DATABASE_URL is never admitted. Key helpers continue to exclude all URL userinfo, including authenticated proxies. This is defense in depth: an executable running with the user's filesystem permissions can still read `<stateDir>/.env` from disk. Imported subscriptionCli.binPath and extraArgs are discarded; local executable/argument choices must be entered by the operator.

The CLI operating list shares the explicit [MCP service variable inventory](../mcp/mcp-stdio-env.ts), including shell/identity, standard XDG roots, display and SSH agent paths, Windows system variables and CA bundles. It also retains REQUESTS_CA_BUNDLE, DBUS_SESSION_BUS_ADDRESS, standard XDG directory/desktop settings and a closed list of non-secret vendor configuration: Claude configuration/temp roots, shell, model, effort, timeout and telemetry/update choices; Codex home/SQLite roots, CA bundle and Rust log filtering. [Claude's environment reference](https://code.claude.com/docs/en/env-vars) and [Codex's environment reference](https://developers.openai.com/codex/environment-variables) define those vendor settings. In particular, CLAUDE_CONFIG_DIR is identical for status-file lookup and launch, and CODEX_HOME survives launch. Credential-shaped names, configured credential references and value aliases remain excluded; no vendor-prefix wildcard is admitted, and exported shell-function values are discarded.

The explicit list also retains CLAUDE_CODE_GIT_BASH_PATH, NODE_USE_SYSTEM_CA, CURL_CA_BUNDLE, GIT_SSL_CAINFO, npm_config_cafile (case-insensitive), EDITOR, GNUPGHOME and GPG_TTY. As in the shared credential filter, short boolean/numeric credential values do not erase unrelated operating switches, and documented telemetry opt-outs survive alias matching; credential variable names remain excluded. ANTHROPIC_BASE_URL and OPENAI_BASE_URL are deliberately excluded, with or without URL userinfo: this subscription path keeps the vendor's endpoint rather than inheriting an agent provider override.

Non-secret operating selectors CLAUDE_CODE_USE_BEDROCK, AWS_REGION, AWS_PROFILE, KUBECONFIG, VOLTA_HOME, NVM_DIR, PNPM_HOME, PWD and HOSTNAME are retained too. npm_config_proxy is admitted only without userinfo, including when its scheme is omitted, and still passes the blocked-value proxy check. GOOGLE_APPLICATION_CREDENTIALS remains excluded because it selects a provider credential file; this is distinct from the key helper's explicit credential-file passthrough. Cloud keys and session tokens remain excluded.

AWS_DEFAULT_REGION, ANTHROPIC_VERTEX_PROJECT_ID, CLOUD_ML_REGION and AWS_CONFIG_FILE are retained as operating selectors. npm_config_https_proxy and npm_config_registry are admitted without userinfo and checked for blocked values; npm_config_noproxy preserves its destinations with userinfo removed, like NO_PROXY. These names do not enable credential-prefix passthrough.

Proxy credential checks retain the raw form and each percent-decoded form until stable, with at most five decoding passes, including combined username/password. At that bound, residual percent escapes (including %25) are rejected as unresolved: a sixth or deeper encoding cannot hide a blocked value. Independent proxy credentials whose decoding stabilizes within the bound, including literal percent characters, remain supported. Decoding is used for admission checks; an admitted proxy retains its original value.

NODE_OPTIONS is retained only when every option is `--use-system-ca` or `--max-old-space-size` with an unsigned integer. A separate heap-size value is normalized to `--max-old-space-size=N`, the form Node accepts in NODE_OPTIONS. Any other option drops the entire variable, including `--require` and `--import`; this never loads an extra Node module through the inherited environment.

W4.3c distinguishes diagnostic `core_session` evidence from permission to send a key. The client wraps every physical managed-port HTTP send with [listener verification](../local-llm/server/managed-listener-identity.ts), including completion retries, stream opening, health, slots, props and template probes. It checks the registered OS start, actual listener PID/data directory, unchanged record and listener after asynchronous reads; multiple known owners across IPv4/IPv6 are ambiguous. A missing, different or unreadable identity withholds the bearer. This gate has a 3 s total ceiling, shortened by the request/probe AbortSignal; no fetch begins after cancellation. A key withheld by the gate is not reported as a key that was sent and refused. External mode keeps the operator's key; the gate does not turn a custom address outside managed/Core ports into an owned server.

Managed-key provenance is retained privately for each headers record, including keys returned by the default Core refresh. A later unreadable/missing record cannot turn that key into an external credential. The optional caller signal flows through Core record rereads, both refresh identity checks and Core status/handshake. Header snapshots distinguish each physical send and a withheld managed key gets fixed authentication advice. No metadata is added to HTTP headers or errors.
