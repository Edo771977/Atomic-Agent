# W22.1 / #1840 — partial Linear admission foundation

Status: current
Owner: docs/reviews/

This PR is deliberately **partial**. It does not activate a Linear channel and does not complete #1840 or unlock #2083/#2087/#2089/#2090/#2125. Baseline: origin/main `dfe1e54754a7527c9c87f1bdb7a96e3b7754a050`. The #233 reservation identifies this chat as the W22.1 owner; the current open-PR search and reservation review found no other Linear owner before implementation.

## Provenance and final disposition

All three requested S commits were genuinely cherry-picked separately with -x, retaining the upstream author and a noreply committer. [Exact S → fork SHA and all 20 file dispositions](w221-linear-provenance.json).

- `fae5b332d` → `4bd647290`: signature/mention primitives retained, request admission rewritten as a pure verifier. Conflicts in channel catalog, TurnOrigin and channel README keep the fork. The held-activation regression pins those decisions.
- `79d8917b0` → `c288271ab`: the non-owner comment-approval test was picked. The comment bridge and dispatcher, including that test, are then removed from the final tree, rather than exposed with incomplete authority checks.
- `7ec53de10` → `4b0751c4b`: the GraphQL cast fix was picked. The API client is then removed from the final tree. No GraphQL transport or credential owner is claimed as delivered.

The three trailers describe source history; they must not be interpreted as three completed functional imports. The final feature disposition remains partial. No other upstream source commit was picked. The compensating adaptation is separate from all three picks.

## Why activation is held

The candidate serves `/linear/webhook` on a standalone port, resolves environment credentials, runs raw issue/comment text as an owner turn, binds comment-code approvals, shares a session per issue and posts the answer without separate publication consent. Its unsigned Linear-Delivery header feeds an evicting 500-entry replay set. Those are different trust/lifecycle contracts from this fork. Keeping the full adapter dormant but importable would still ship a credential reader and arbitrary transport seam.

The final tree therefore contains no catalog registration, runtime origin, listener, GraphQL client, credential resolver, approval bridge, session map or dispatcher. Configuration and HTTP role owners remain unchanged. No new credential file exists, and both existing .env/config inventories remain protected. This proves absence of the new credential/approval surface, not the safety of a future enabled owner or a stronger same-UID OS boundary. Concurrent credential foundations #316/#320 are not rewritten.

## Delivered contract and tests

The pure factory accepts a pinned binding, organization, exact owner ids, viewer and handles. The caller supplies raw bytes, secret and clock; no secret source is accessed. Valid HMAC precedes parsing, nonnegative safe-integer freshness is ±60 s, body ≤512 KiB. Signed actor and comment-author ids must agree, apps/foreign organizations are refused, expanded issue id cannot contradict issueId. Metadata display text is framed with frameUntrustedText and bounded. The returned object is ordinary untrusted data, **not an execution capability**. It preserves actor and thread so a future session mapper cannot silently use issue id alone.

Replay keys come from authenticated body fields, not mutable header ids. Changed body/signed comment id remains a duplicate. Live entries survive saturation and the inclusive freshness boundary, including future-dated input. Capacity is 512 by default (hard 4096); accepted admission quota is 20/minute by default (hard 100). A backwards caller clock fails closed. State is bounded, in memory and per instance; this does not certify durable exactly-once task creation, cross-process leadership, hourly quotas or restart behavior. No task is created here.

Assignments require explicit onAssign and a transition to the pinned viewer. Own comments and unrelated events are ignored. Request bodies, names, ids and malformed payloads never become logs/errors; fixed rejection statuses contain no event. Synthetic credential-like data appears only in test fixtures. Every ingress test forbids fetch and sets offline; one also runs with the tool-child marker. No real HTTP/Linear service or provider is used.

Test-first evidence in [the machine-readable report](w221-linear-verification.json):

- Before any source pick: the held-activation tests pass, while admission fails collection because the module does not exist. This is a collection RED, not a claimed behavioral assertion.
- After all three source picks, before adaptation: 2 passed / 36 failed. The new admission factory is absent and the candidate credential/activation files violate the hold. These failures are distinct from the original upstream tests.
- Before the follow-up edge correction: 58 passed / 1 failed, accepting a negative signed timestamp near the epoch. A second targeted RED demonstrates an expanded issue id inconsistent with issueId (2 failed, remaining cases filtered). Both are corrected without changing their assertions.
- The selected upstream signature and mention tests are retained. The pure mention-option parser was restored after the first adapted run exposed two missing-helper failures and one new test-type diagnostic. No allowance was added.

## Gates before runtime activation

The module README gives the required tests and boundaries. Specifically, a later #1840 slice must integrate authenticated ingress into the existing tunnel gateway; durable idempotency before queueing; current configuration and ownership at the queued boundary; birth/thread/actor/organization partition; incognito/foreign-session refusal; taint after the agent resets its gate at turn start; B1, live egress and ordinary-chat Privacy Shield archives; owner-mediated credential access and child refusal; exact-origin bounded transport; and exact-destination/draft local-human publication consent. Comments, model output and inherited bearer keys cannot authorize actions or resolve approvals. Future config/status APIs need serve authentication, explicit admin/read scopes and sanitized named-token status.

This PR adds no listener or public-read exception and no new route/scope. It cannot certify runtime cancellation, private-session lifecycle, taint enforcement or consent on an enabled channel, because it deliberately creates no turn or outgoing operation. Independent review should approve only this foundation, with activation held. No merge is performed by this task.

## Verification

Static review of #411 at `254607657cb8f1abd0328aeb5e8a234e36e0fa28` found that a mention beyond the retained 12,000-character prefix could admit a different request. It also found an unbounded optional Markdown-label scan. The correction refuses oversized comments with 413 and passes the same complete body to mention detection and framing. Profile detection recognizes only URLs; stripping unwraps only a directly adjacent, single-line label of at most 256 UTF-16 code units, using a fixed 260-code-unit lookbehind slice. Unrelated brackets and longer labels are preserved. No service or runtime activation was added.

Tests were added before the correction: **64 passed / 4 failed** (two oversized-comment assertions and two label-preservation assertions). With the same assertions, **68 passed / 0 failed / 0 skipped**. Additional passing cases cover the exact comment limit and a harmless synthetic document with 16,384 unmatched opening brackets. Its observed duration fell from approximately 360 ms to 0.14 ms in this local run; this is an observation, not a timing assertion or portable benchmark. [Review RED/GREEN records](w221-linear-review-verification.json). The original pre-review gate counts below remain historical; the correction's final gates are recorded in that report.

Reproduce the review RED by checking out the separate test commit `20dda039a3adfd0542833a27b1902ba4ee602174` and running `npx vitest run src/channels/linear` with the same lockfile dependencies. Run the same command at the subsequent correction commit for GREEN. All fixtures are artificial; the factory and channel remain inactive.

`npm ci --foreground-scripts`: passed, only the existing esbuild postinstall. Dependency manifests unchanged. Lint and import checks pass (2911 modules, 12174 local edges, zero runtime cycles/exceptions). Test types pass with the existing explicit debt and no new errors; no debt allowance changed. Test-typecheck counts: 5872 roots, 136 test TSX and 663 existing debt diagnostics. Docs check: 446 active files and 21 instruction files, passed.

Final focused run: **119 passed, 1 failed, 0 skipped**. All **62 Linear tests pass**. The sole failure is `buildExtraChannels builds every definition with its own config and inbox, and returns the enabled ids` in `src/channels/build-extra-channels.test.ts`: POSIX `/state/inbox/...` expectations differ from Windows path resolution. A clean detached checkout of the exact baseline reproduces the same named failure (2 passed, 1 failed). The baseline test and path owner are unchanged; no skip or allowance was added. This group also exercises channel registry, existing webhook signatures/replay cache, simulated tunnel behavior and protected credential inventories.

Reproduce the candidate with `npx vitest run src/channels/linear src/channels/build-extra-channels.test.ts src/channels/channel-registry.test.ts src/http/webhook-signature.test.ts src/http/webhook-replay-cache.test.ts src/cli/serve-webhook-tunnel.test.ts src/config/state-credential-paths.test.ts`. On the exact base, run `npx vitest run src/channels/build-extra-channels.test.ts` with the same dependencies to compare the Windows failure. The JSON report includes names and RED/GREEN counts. No complete-suite result is claimed: `npm test` was not run for this inactive pure foundation. No live Linear, provider, public listener or publication was exercised.
