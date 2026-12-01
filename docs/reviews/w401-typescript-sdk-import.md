# W40.1: TypeScript SDK proposal after the startup prerequisite

Status: current
Owner: docs/reviews/

This is the reopened SDK proposal for #233, from refreshed `origin/main` `7738f2cb9113a4c4ebc2921a956de4dd18bda839`. Origin is `https://github.com/Edo771977/Atomic-Agent.git`; upstream is `https://github.com/AtomicBot-ai/atomic-agent.git`. The [historical #370 deferral](w401-typescript-sdk.md) and its observed JSON/probe remain preserved. The prerequisite was fixed separately by #372, already on this base. At publication this client is not recorded as already imported on main; independent review and merge are coordinated separately.

Main advanced during publication to `a2c13dfa1` and was integrated. The sole conflict was adjacent W10.3/W40.1 documentation; both series and every new main test/manifest entry were retained. No sidecar protocol or launch source changed in that integration. Validation was repeated with fresh root/SDK artifacts after integration: 61 focused cases and 5 paired process cases pass, both artifact hash/mtime pairs stay unchanged during Vitest, and all static results remain as recorded below.

## Complete source and new import

Merge `664e164270c2ee3ec36057c9e7f47cb8169dae8b` has exactly one source S in its second-parent range. Main had no SDK path or patch equivalent (`git cherry` returned `+`). The old rehearsal is not treated as an import. Tests were committed first on this new base in `80f844fb2`.

| Complete upstream S (13 files) | Actual new cherry-pick -x |
| --- | --- |
| `ed97e46bb3d0f25e097e88fdd5f92a49851f8c29` | `8dbfa23347525100586d4a23e7358cd147c06644` |

The source import had no textual conflict; sidecar README and Vitest discovery merged automatically. Adaptations follow separately. The duplicate discovery glob introduced by test-first setup was removed. Source author/committer addresses are noreply. The proposal's own source import is limited to #1615; accepted main ports arrive only through the normal integration above.

## Repeated fail-before evidence

Fresh unchanged S was transpiled with the installed TypeScript compiler to temporary `.mjs` files; only import suffixes changed. The new tests ran before the cherry-pick/adapters. Both the original fake peer and a separate serial peer backed by the fork's actual `TurnController` reproduce event contamination and duplicate approval callbacks.

| Phase | Observed RED |
| --- | --- |
| Unchanged S, complete first lifecycle/bounds group | 0 passed / 28 failed, no skip |
| Actual S build with the real compiled sidecar | 0 passed / 1 failed: second run contained `first` and `second` user events |
| Unchanged S, cyclic/oversized approval output | 0 passed / 2 failed |
| Prior local adapter, before graceful fatal teardown | 0 passed / 1 failed: child did not exit normally |
| Current adapter, before requiring approval ownership | 0 passed / 1 failed: unowned prompt reached a callback |

The original-source timeout cases use the existing 15-second Vitest ceiling: the unbounded client leaves the cancel-aware peer waiting. No timeout or quarantine was raised to hide a failure. The [compact receipts](w401-typescript-sdk-import-verification.json) record names, commands, source files/hashes and actual outcomes. The previous rehearsal is evidence only; it is not the new import.

## Fork adaptations

One client FIFO owns active run listeners and approvals and also serializes `start_session` barriers. Queued runs stay off the wire. Queued cancellation/iterator return removes only that operation; active cancellation invalidates callbacks and waits for both turn response and cancel acknowledgement before handover. Stale thread handles reject. Server main/router, public `runTurn`, locked `executeTurn`, C1/Fusion runner ownership and CLI/bootstrap/#351 code are unchanged.

Only an approval prompt with the current session ID can reach a callback; IDs are deduplicated per run. Decisions are explicit and once-only. Missing/failed/invalid/cyclic/oversized decisions deny; remembered `grant`/`grantHost` values are refused even through the low-level transport. Cancel/completion/exit discard late answers. External callbacks occupy a finite slot until actual settlement; saturation denies without invoking another callback. Inherited tool-child presence refuses launch before options.env can clear or overwrite it. No marker is removed and no owner/launch/session field becomes a credential or permission grant.

The protocol mirror matches fork request/event names, core payloads, approval categories, risk levels and closed request-error vocabulary. Project event views remain opaque; there is no project-card UI. Remote error text/stacks/stderr and synchronous Node launch-validation details are discarded from client error messages; unknown remote codes map to the closed fallback.

Frames, queued payload snapshots, pending requests/deadlines, streaming backlog, result history, approval IDs/callbacks and stderr have finite budgets. Queue overflow rejects excess work locally. Event overflow clears retained history/backlog and cancels before handover. Fatal transport failures settle all requests/queued operations, reserve at most one small shutdown control frame, then use finite EOF/termination/kill waits. This gives the fork an opportunity to cancel its owned work before forceful fallback. The private byte stderr tail is cleared on exit and withheld. Defaults, ceilings and per-case behavior are owned by the [SDK guide](../../sdk/typescript/README.md).

## Real process and CI artifact setup

The SDK process test imports the emitted SDK and launches the actual root `dist/sidecar/main.js`; there is no alternate bootstrap, argv mutation or fake sidecar in that test. Synthetic state/workspace and the existing loopback network tripwire isolate it. A scripted HTTP/SSE responder supplies local fixtures without a model or paid provider. The test verifies two concurrent runs, one explicitly denied filesystem write, queued cancellation without aborting its predecessor, active cancellation closing the held HTTP response, the next turn, session replacement, typed closed server errors and shutdown. It asserts an empty non-loopback-attempt log. Other unit tests use inert peers and start no runtime/model/tools/stores.

The default/no-canvas Linux test matrix's existing typecheck step becomes a real root build; Windows retains its existing real root build. Both prepare SDK build and explicit SDK test types before Vitest, then set `ATOMIC_AGENT_SIDECAR_ENTRY_TEST_BUILT=1` so #372 does not concurrently rewrite dist. The real SDK test requires both artifacts and never skips for missing dist. The SDK test command prepares both builds and types before its one-worker SDK selection. No extra global suite/job is added; no test writes a shared build directory during the configured CI run. A separate paired selection of #372 process tests and the SDK real-process test passed 5 cases with root-main/SDK-index hashes and mtimes unchanged during Vitest. Fatal close uses the ordinary 5-second phase budget, giving the fork its shutdown opportunity before bounded fallback.

The four SDK test files are one module block in the native Windows manifest; every existing file and #372 registration is preserved. Package stays private, Node >=25.7, no added dependency, publish/install hook or npm publication. The root lockfile/package do not change. The historical #370 report only receives a dated pointer to the resolved prerequisite/new proposal; original observations remain intact.

## Validation

Fresh install, separate root/SDK builds, SDK test types and all four root static gates were executed; exact results/limitations are in the evidence file. The focused run passes **61 tests in 7 files**, one worker: SDK, manifest, existing cancel scope and operator-only CLI seam. Full global/Windows-core suites and paid/live-model evals are not claimed. No self-review, approval or merge is performed by this implementation chat.
