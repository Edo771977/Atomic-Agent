# W20.1 base: Telegram session grants

Status: current
Owner: src/channels/

This receipt records the original #1859 review for issue #233 and the subsequent owner-binding and label changes. No real Telegram sends, provider calls or model runs were performed. Tests use synthetic requests, fake bot APIs and disposable state. The candidate includes the label changes from #1922. Its forum hint is inapplicable to the paired-owner DM fork. #1938 remains separate. This work does not close the broader consent/runtime deferrals #235 and #266, change existing REST approval authority, or add permanent grants.

## Source and fork map

The two commits were selected from the second-parent histories of the upstream merges, not from their merge diffs. The first-parent/second-parent ranges each contain exactly one source commit; the second source directly follows the first. There is no separate merge-base prerequisite in this chain.

| Source | Upstream merge | Fork commit | Scope |
| --- | --- | --- | --- |
| `ef4cc19fc9ce1776883bc2dfef048adfd5f88ccd` | `53692a423655baf3ae0b20c6951eea528305a59a` | `7e807d3b530378c2a45e0a9fdd598e2eb0ed0eee` | Telegram category/shape buttons, labels, callback decisions and tests |
| `0799315ab67486c351c4beb7ea31c4b39e24cfe8` | `5a64d0ef2564c8fe952d0038785eb89fb77cf4f7` | `964312c5ea4451a4302fdb20a7e08399326f31f3` | Widen mock call tuples before indexing |

Both fork commits retain their individual `cherry picked from commit` trailers. Source authors and the fork committer use noreply addresses. All adaptation commits use the fork owner's noreply address.

| Source file (5/5 accounted for) | Fork treatment |
| --- | --- |
| `src/channels/docs/adapters.md` | Imported paragraph, preserving the existing fork guide |
| `src/channels/telegram/approval-grant-buttons.ts` | Initially imported from #1859, then updated with the #1922 label formatter |
| `src/channels/telegram/approval-bridge.ts` | Imported, then guarded by live host context |
| `src/channels/telegram/approval-bridge.test.ts` | Imported; trusted host capture added to the existing unit harness, without weakening assertions |
| `src/channels/telegram/approval-bridge-grants.test.ts` | Imported including the separate source typing fix; same explicit host harness dependency |

Initial checkout: `origin/main` at `bd3e738378a6f1f647b7a23c88ecb8998da7da59`. Integrated main: `5fbd35727f2649fde99582715831562105cda4ea`, via `8b92936caa296a46feb7e20cba25fd44e64c4acd`. The added main commits concern subscription reporting and the provenance census; they do not supply Telegram grants. The feature remains separate from W21.1/#1820.

Final integrated main is `9ca97b8ab7e9dddabe7cb073c38ad6d4d7db09f0` (#367), via `3f091941a2e5b2eb092855409ddc24acc411a290`. Its Fusion throughput delta changes neither Telegram nor ApprovalGate. The manifest merge preserves both features' registrations; the triage delta against that main changes only the #1859 source row. Production code has not changed since the three adaptation commits above; subsequent local work only merges main and records documentation/test registration.

## Adaptations and observed fail-before checks

| Problem | Adaptation commit | Test and observed result before correction |
| --- | --- | --- |
| The gate had no read-only context invalidated by a grant reset | `08f62d0ff62b69e157b5f1351f480861281b573c` | [pending-grant-context.test.ts](../../src/approval/pending-grant-context.test.ts): 4 failures before, 4 passes after. Tests cover exact pending entry, abort, external resolution, per-chat/global reset and another chat remaining live. |
| A source button could outlive its request, birth, route or owner; delayed sends could resurrect offers | `d3a223ae507cd67afa4b3e77ab4279cfb7216735` | [approval-bridge-session-security.test.ts](../../src/channels/telegram/approval-bridge-session-security.test.ts): full 19-case test copied to the source-only baseline produced 9 failures / 10 passing controls, then 19 passes. Real channel/gate tests initially produced 4 failures / 1 passing control for current, birth replacement, `/new`, withheld-before and withheld-after. |
| A changed live owner during a poller outage left an old callback registered until reconnect | `4f4a5d3b0bf7830e3ab72100a07e3a8f50de80c3` | [telegram-channel.test.ts](../../src/channels/telegram/telegram-channel.test.ts), `W20.1 binds a real gate's session-grant buttons through the channel: owner-revoked-down`: 1 failure before, pass after. All seven binding cases pass, including same-owner reconnect. |

The source grant test was first copied onto the initial main: 7 failures / 2 passes. Two failures were waits for the absent grant decision, not test collection failures. After the two source picks, the original bridge, question and grant files passed 52 tests. Before the second source commit, test typechecking reported four diagnostics in the upstream mock tuples; that diagnostic run also caught one incorrect AbortSignal argument in the new local fixture, corrected before its behavioral RED run. It is not attributed to upstream.

[approval-grant-context.test.ts](../../src/channels/telegram/approval-grant-context.test.ts) adds nine host capture checks. Its initial missing-module collection error is recorded as such, not counted as behavioral fail-before evidence. [approval-bridge-grant-policy.test.ts](../../src/channels/telegram/approval-bridge-grant-policy.test.ts) adds ten preservation controls: protected categories, one-shot consent, exact grantKey, B1 hard deny, a distinct fork and refused worker. These are passing invariants, not claimed prior regressions.

## Preserved authority and lifetime

The offered `s` and `a` choices use the existing TUI predicates and `ApprovalGate.resolve`/`recordGrant`. Only an offered callback from the paired owner, in its exact chat/message, can request that grant. The host checks the same pending request object, gate context, session birth, approval subscription, live owner generation and egress before offering it and again before accepting it. A retired check stays retired. Missing/legacy state, absent host capture and failed policy/store checks cannot offer a session grant. The gate context uses weak ownership of pending entries, not an accumulating per-session registry.

Category grants keep the gate's grantKey restriction; command-shape grants do not cover dangerous commands. Existing protected-input, credential, configuration, organization-policy and worker refusal paths remain dispatch guards. A new chat/fork has a different identity and no inherited grant. Grants retain the existing TUI session lifetime; the new pending offer is bound to the exact live request and expires with the existing bridge timer. There is no new persisted grant store or TTL design.

One-off answers and saved-rule choices remain available on a current route. Changing the paired owner calls `expireAll` on the previous bridge and invalidates every pending offer, including one-off prompts. Same-owner reconnects retain pending offers. Session-grant buttons additionally require a current grant context. Real owner-bearer and launch consent work remains separately owned.

## Verification

The focused command on the integrated candidate was:

```text
node node_modules/vitest/vitest.mjs run src/channels/telegram src/approval src/runtime/composition/runtime-approval-pending.test.ts src/runtime/cross-session-policy.test.ts src/tools/os/fs/fs-input-guard.test.ts src/tools/os/fs/fs-input-consent.test.ts src/tools/os/fs/fs-masked-secret-guard.test.ts scripts/run-windows-core-tests.test.ts --configLoader native --maxWorkers=1
```

Final result on integrated main #367: 71 files passed, 1,048 tests passed and 2 skipped on Windows, including all 8 manifest tests. The earlier run before #367 passed 1,040 tests in 70 files, with the same 2 skips and the manifest separately passing its then 6 tests. The skips remain visible; no exclusion, quarantine, timeout or test-typecheck allowance was added. The Windows manifest registers the eight bridge/gate/channel files as whole-file critical tests. No global suite was run.

The two skipped tests are the existing POSIX permission checks for an unreadable Telegram lockfile and failed unlink on this Windows host. Static gates pass: `npm run lint`, `npm run imports:check` (2,906 modules, 12,168 local edges, zero runtime cycles/exceptions), `npm run typecheck:tests` (5,863 roots, 136 test TSX, 663 existing debt diagnostics, no new errors) and `npm run docs:check`. Local raw logs are retained outside the checkout in `w201-evidence-20261201`.

## Frozen W21.1 integration check

PR #405 was inspected at `958c59833ea9fd392de39daa27399db707044ce8`, separately from its author's reported results. `git merge-tree --write-tree 8b92936caa296a46feb7e20cba25fd44e64c4acd 958c59833ea9fd392de39daa27399db707044ce8` succeeds with tree `9422ea92bd3f689b52c8c0f8217c257cb3449d0c`. A separate detached worktree materializes exactly that tree at local-only synthetic commit `4a253389c79187b646147c07204efd020c2a9760`. No #405 production code is imported into this PR, and its author checkout is untouched.

After integrating main #367, `git merge-tree --write-tree 3f091941a2e5b2eb092855409ddc24acc411a290 958c59833ea9fd392de39daa27399db707044ce8` also succeeds, now with tree `8d94d5b6e805f0bec92c2b70700ae3e5b270cc63`. The same private worktree was advanced to local-only commit `f0560a389daba8111287c7841f11fb0fcd189744`, with that exact production tree and the same four added test cases. The final five-file command below was rerun on this combination: 228/228 pass in one worker. Neither text compatibility nor the other author's 125 tests is substituted for this run.

The combined map, inbound handler, channel, bridge-security and session-fork files pass 228 tests, including four added local integration cases. Those four cases use the public fake-bot inbound/callback handlers, a real ApprovalGate, the real `/fork` handler and a disposable SQLite SessionStore. They cover normal owner DM and private topic, after either a genuine session grant or an externally ended request: a fork changes session/birth, preserves origin/topic and releases the parent route; it has no parent grant, asks again and requires its own offered button. Replaying the parent's old button leaves the new request pending. The fork itself is exercised between turns, not by assuming an unreachable busy-turn admission.

Reproduce the combined checks in the prospective tree with `node node_modules/vitest/vitest.mjs run src/channels/chat-session-map.test.ts src/channels/telegram/inbound-handler.test.ts src/channels/telegram/telegram-channel.test.ts src/channels/telegram/approval-bridge-session-security.test.ts src/session/session-fork.test.ts --configLoader native --maxWorkers=1`. Apply the local evidence patch `w21-real-fork-integration.patch` there to include the four extra cases. Their production tree remains the exact merge-tree result; only the test file is augmented in that disposable copy. The recorded first combined command also named nonexistent `src/channels/channel-fork.test.ts`, which Vitest did not select; the actual `src/session/session-fork.test.ts` was then run explicitly (8 passes). Counts include only files actually collected.

This establishes compatibility for these frozen heads, not a future merge approval. Later main or W21.1 changes require the corresponding seam check again. No Slack/topic-creation follow-up, global suite, paid inference, real Telegram transport or CI result is claimed here.

## Owner binding and label follow-up

The candidate incorporates main `d7c0896ff`, including the paired-owner DM fork
from #405. Each approval bridge captures the owner binding before a route can
offer a decision. A change of owner replaces that binding and expires pending
offers even while polling is down. A later pairing with the same numeric user
ID creates a fresh binding. Same-owner reconnects keep the original binding.

Upstream #1922 `27391a9cb0638204dceab3793925587516db4aa5` was picked as
`06ee0d86464cef04cdec38cdedbb5bfec082174b`. Five of its eight files supply
the label formatter, bridge/buttons and their tests. The fork uses its own
adapter documentation and two remaining upstream files concern forum forks.
The paired-owner DM command from #405 has no topic creation or administrator
permission request. #1938 covers other adapters and remains separate.

The eight owner-binding assertions failed before the predicate existed and
passed with the change. A ninth static test checks that a route needs both its
original owner and its current bridge, turning green after route binding was added. Six formatter tests and eight Windows test-manifest
checks also passed. These checks use static inputs. The earlier base review
above records its own test runs.
