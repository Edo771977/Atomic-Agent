# Error reporting

Status: current
Owner: src/error-reporting/

Owns outbound error scrubbing/report envelopes and failure-safe delivery. Reports are opt-in: the runtime builds the Sentry client only when `analytics.errorReports` and `analytics.enabled` are both true and no kill switch (`DO_NOT_TRACK`, `ATOMIC_AGENT_ANALYTICS=off`, offline) is on (`buildRuntimeTelemetry`), and its reporter getter answers `null` while an incognito chat is open (`IncognitoSessions.anyOpen`, issue #29). Scrub credentials before external reports; local traces have a different privacy contract.

Entry point: [error-scrubber.ts](error-scrubber.ts). [Secret detector](secret-detector.ts) is the shared credential masker (vendor key shapes including Stripe secret/restricted keys and Telegram bot tokens, PEM keys, URL passwords, secret-named pairs, exact known values) behind the scrubber's allowlisted message and the masking of tool output before the model reads it (`src/tools/tool-output-secrets.ts`); its patterns stay linear and leave hashes, UUIDs and base64 alone. [LLM failure tags](llm-failure-tags.ts) reduce the runtime's `llm_failure` turn context (provider, local engine, outage wait, engine process state, and the failed request's route and port class, never its address or port number; for a refused connection also whether the engine process was alive and a bucket of how long the turn waited; `port_holder: other_process` for a 401 on the managed port with our engine not running, ATO-1277) to fixed words and counts; anything outside a vocabulary is sent as `unknown`, and these tags stay out of the fingerprint. [Subscription CLI tags](subscription-cli-failure-tag.ts) add `cli_failure` (a fixed word such as `timeout`, `limit_reached`, `not_signed_in`) and `cli_exit_code` for a failed Claude Code or Codex run (ATO-1446), never its stderr, binary or path, also outside the fingerprint. [Rate limit](sentry-rate-limit.ts) drops an event once the same grouping key (the fingerprint the envelope attaches, from `buildFingerprint`) was sent 10 times in the last hour by this install; the counter is kept in `sentry-rate-limit.json` in the state dir (key hashes and timestamps only) so restarts do not reset it. A turn that failed on Atomic Chat's API key protection (`atomic_chat_key_required`, ATO-1274) is the person's to fix and already told in plain words, so the runtime does not report it. Read the root instruction route and the underlying domain instructions before cross-domain changes.

A local context window too small for the fixed prompt produces actionable local guidance and is excluded from error reports.

B7a3 adds provider-refusal reason, structural request path and code tags. Reasons and codes use closed literal vocabularies; unknown codes are dropped, never merely checked for identifier shape. Parameter paths retain only known structural words and strip indices/user-map keys. Raw provider text stays local. Offline, opt-out and incognito gates remain in force. [Review](../../docs/reviews/b7a3-provider-refusals.md).

Prompt-budget and truncation tags report numeric token counts for the failed request (ATO-1678).

[Grammar failure tags](grammar-failure-tag.ts) add `grammar_path` (`server_refused_grammar`, `server_refused_request`, `parse_failed`, `repair_failed`) to a `GrammarError` and, for `repair_failed`, `grammar_skipped` (`yes` / `no`), outside the fingerprint (ATO-2422).

Checks: `npx vitest run src/error-reporting` when tests are present; `npm run lint`; `npm run docs:check`.

The serve key joins the same exact-value masker through the in-memory [process registry](process-secrets.ts), including keys from `--api-key-file` or `--api-key-stdin`. The fork keeps independent, releasable registrations for each server rather than replacing a global label; runtime export/report consumers and low-level output masking share those registrations. Removing `ATOMIC_AGENT_API_KEY` from `process.env` prevents subsequent child inheritance. `unsetenv` does not erase the original operating-system environment block, readable for example via `/proc/<pid>/environ` or `ps eww`. Prefer stdin or an owner-only file with the environment variable absent. This does not resolve the inherited-owner credential boundary documented in [fork #235](https://github.com/Edo771977/Atomic-Agent/pull/235).
Expected Fusion budget and worker stops are excluded from crash reports by their named cause; unrelated failures still report (`fusion-stop.ts`, ATO-1677).
`cli_reason` is a fixed word derived locally for subscription CLI failures (ATO-1679); raw CLI output is never included in that tag.

B7a5 accepts the fixed start_pending liveness reason and reports the existing fixed engine-exit reason for a failed start. No marker content, PID, provider text or log lines enter the new tag.

`upstream_error_type` admits only `invalid_request_error`, `authentication_error`, `permission_error`, `not_found_error`, `rate_limit_error`, `api_error`, `overloaded_error`, `server_error`, `exceed_context_size_error`, `unavailable_error`, `not_supported_error` and `insufficient_quota`. Unknown types are omitted even when they look like identifiers; Google array bodies use the same gate.

Reported parameter paths come only from the parsed `body.param`; prose is never a parameter source. Reason classification still matches provider wording locally. A provider sentence quoting the person can influence the selected reason, so it is a diagnostic hint, not an authenticated account of the refusal. Its reported value always remains in the closed reason vocabulary.

The legacy `extractUpstreamParam` prose utility is internal and reserved for tests; production reports read only `body.param`.

`mayContainProjectedSecret` is a conservative admission preflight for export parsing, using prefixes from the same shape definitions as the masker and the other rules' cheap checks. Its input has presentation syntax and whitespace folded; callers must check known values separately. It can avoid unnecessary Markdown parsing, but does not replace credential masking or authorize output. Synthetic controls cover each detector family.

ATO-1674: only near_miss unregistered-tool streaks are not sent to error reporting; mcp_like and other streaks still report with their fixed class; local traces and warnings remain.

`knownSecretsFromEnv` is the shared compatibility catalog for environment values, configured masking-only snapshots and registered live credentials. Consumers supplying an explicit child-safe environment still receive those process-owned masking values; none are copied back into the environment. For example, `knownSecretsFromEnv({})` skips ambient variable enumeration but still includes configured snapshots and active registrations: passing an environment is not an isolation/reset switch. Configured snapshots first pass the same minimum-length and usable-value checks as inferred environment credentials; active serve registrations retain their verified-credential masking contract. This also protects durable-memory admission and persisted step details.
