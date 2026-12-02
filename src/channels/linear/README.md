# Linear webhook admission — partial W22.1 foundation

Status: current
Owner: src/channels/linear/

This is a partial port of upstream #1840, not an enabled Linear channel. The three source commits were cherry-picked separately with `-x`; the candidate's listener, API client, credential resolver, comment approvals and turn dispatcher were removed from the final tree. Linear is not registered in the channel catalog and no HTTP route, configuration control, provider request or publication is added.

## Pure contract

`createLinearIngress` in [linear-server.ts](linear-server.ts) is an in-memory verifier, despite the historical filename. It opens no server and reads no environment, credential file or session. Its caller supplies synthetic or operator-owned request bytes, a signing secret and the clock. It returns ordinary **untrusted data**, never an execution or publication capability.

- The only recognized path shape is the explicitly pinned `/webhooks/{binding}`. There is no listener here; future integration must use the existing tunnel gateway. Main-API paths, the upstream `/linear/webhook`, alternative names, trailing slashes and query suffixes are refused.
- At most 512 KiB, HMAC-SHA256 of the exact bytes before JSON parsing, then a nonnegative safe-integer timestamp within 60 seconds. Malformed input returns a fixed status and no event.
- The operator pins the organization, viewer id, exact owner allowlist and mention handles. A signed user actor must agree with the comment author; app authors, foreign organizations and ambiguous expanded issue ids are refused. Display names, titles and body text confer no authority.
- Comments require a mention and are refused with 413 above 12,000 UTF-16 code units. The same complete text is used for mention detection and framing; an admitted request is never prefix-truncated. Profile detection scans only the URL. Removal additionally unwraps a directly adjacent single-line Markdown label of at most 256 code units, inspecting at most 260 preceding code units per URL; unrelated brackets and longer labels remain text. Assignments are off by default and require an explicit transition to the pinned viewer when enabled. The result preserves organization, actor, issue and thread as separate fields for a future session partition.
- Event ids from the signed body drive deduplication, not the unsigned delivery header. At most 512 entries by default, hard ceiling 4096. Unexpired entries are never evicted to admit a new event; saturation refuses with 429. Expiry preserves the inclusive signed freshness boundary, including future-dated deliveries. Default admission quota: 20 events per minute. A backwards clock refuses with 503.
- Titles, names and text are bounded and passed through `frameUntrustedText`; chat-template control markers are neutralized. The result's `outsideContentSource` is data describing what a future runtime must mark **after** its turn-start reset. It does not mark a live approval gate or provider-policy cell itself.

The cache and quota are per instance and in memory. They do not prove durable exactly-once task creation, process leadership, cross-process quotas or replay protection across restarts. A new authentically re-signed event after the freshness window is not a recorded task. Those remain activation gates.

## Activation remains held

No `channels.linear` setting starts anything in this build. Do not configure production keys or a Linear webhook for this slice. No key writer/reader or new credential path ships. Existing `.env` and user-config protected inventories remain unchanged; the held-activation test pins them and the absence of the candidate resolver. This is not a certification of a future credential owner or protection against arbitrary same-UID native code.

Before enabling the channel, a separate #1840 integration slice must prove all of the following with tests written first:

1. Authenticated ingress only through the tunnel gateway; signature and durable idempotency before queue admission, bounded body/time/task quotas, offline startup and live shutdown.
2. Current organization/owner and resource authority at the runtime boundary. Session partition by organization, actor, issue and thread, validated birth/ownership, no incognito or foreign reuse, queued cancellation and cleanup.
3. External-content taint after the agent's turn-start reset, persisted read/folder policy, B1 dispatch and send-time egress; the owning ordinary chat's Privacy Shield archive. Framing alone is not taint.
4. Operator-only credential loading with existing validated owners, child read/write/delete refusal in supported guarded paths, exact API origin and redirect policy, bounded responses, no key in prompt, logs, status, traces or Sentry. Do not rewrite the concurrently owned credential foundations #316/#320 here.
5. Explicit local-human consent binding exact destination and exact draft before publication, rechecked after waits. No owner API key, model text, high trust level or Linear comment grants authority. An external session must refuse unavailable approvals, and a comment must never resolve one.
6. Mandatory serve authentication and explicit admin/read route scopes for any future configuration/status APIs; no identity, issue text, numbers or raw errors in named-token status.

Upstream follow-ups #2083/#2087/#2089/#2090/#2125 are not imported, and must not be started or counted as done merely because this foundation merges. #1840 remains partial. [Provenance, RED/GREEN evidence and review gates](../../../docs/reviews/w221-linear-admission.md).

Checks: `npx vitest run src/channels/linear` and the catalog/tunnel/credential seams listed in the review; production lint, import boundaries, test types and documentation checks. Tests use artificial signed bodies and simulated transports; no Linear account, key or external service is contacted.
