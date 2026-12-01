# W40.2a: observed Fusion throughput

Status: current
Owner: src/tools/fusion/

Proposed port of upstream #1602 under fork #233. Base: `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`. This is implementation and test evidence for independent review, not a merge or review approval. W40.2b/#1636 and W40.2c/#1637 are not started; C1e, W34 and W27.1 are outside this port.

## Source chain and equivalence check

Merge `28f81e338d993b4e9fe3ac0cff29c1536fc4106a` contains exactly these two source commits in its first-parent/second-parent range:

| Source S | Fork commit | Delta |
| --- | --- | --- |
| `4d2d61d98b32625be20b2c83c896cd9759cd81d9` | `48e49f58362b278e0750eb0ccd377911d34b17cb` | Per-turn samples, planner result line and optional journal speed. |
| `67d7320ae9ff1a28b8eefd65e8b29cc5b29c2920` | `66c132ded92e61f165f76bc8f44873a440475e7e` | Gate fix: per-completion time instead of whole task duration, only successful workers. |

Both retain `cherry-pick -x`. There are seven source files across the chain. Reachable main has neither trailer nor an equivalent observed-throughput result: `git cherry` reports both sources `+`, the leg-speed module is absent, and the delegate behavioral test fails on main. These are separate provenance and behavior checks. Main already has local timing/token counters, scheduling/queue/approval waits, task work-time reports and project estimates; those existing capabilities are retained, not reimported or counted as new usage accounting.

The open-PR check found #351, #355, #356, #357 and #358, with no competing #1602/Fusion measurement port. [Reservation](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7305281243) records W40.2a alone. W27.1's active checkout changes usage history, usage-meter, CLI/config and runtime-inference files; none is changed here.

## Source-to-fork mapping

| Upstream area | Fork handling |
| --- | --- |
| `leg-speed.ts` / tests | Imported; averages use total tokens divided by total observed time. Display rounding is unchanged. Fork adds separate timing bases and finite-sample checks. |
| `worker-result.ts` | Added generation observation before the existing usage-less early return. Existing `usage`, `localTokens`, billing, file evidence and status logic are retained. The existing options constructor gains an optional injected clock, rather than becoming the upstream function-only constructor. |
| `turn-budget.ts` | Added a measurement map and observer tied to its owning turn. USD holds, request ownership, limits, family counts and settlement methods are unchanged. |
| upstream `outcome-log.ts` | Its ATO-949 implementation is the fork's `outcome-journal.ts`. Only that existing bounded journal gains optional numeric `tokensPerSecond` and enum `speedBasis` fields. The richer fork `outcome-log.ts`, receipts and acceptance evidence are unchanged. |
| `fusion-delegate.ts` | Existing completion observer records the sample, and the result renders the turn's observations. Fork checks, callbacks, nonce framing, routing and approval services are retained. |
| README / Windows manifest | Guide describes timing provenance and omissions. `leg-speed.test.ts` is critical beside the related Fusion tests, without a new deferred/quarantined entry or a reordered supplemental list. |

The common runner and C1 worker/core/origin/policy files, provider/member configuration, prompt builders, runtime request accounting, session usage history, receipts and reviewer selection have no production diff in this port. W27.1's history/settlement is not duplicated. No inference, paid evaluation, model download or endpoint probe is performed.

## Measurement semantics

Samples identify the configured provider and model, using an untruncated internal key and a bounded/path-safe display label. These are observed executions on that route, not served-weight attestation. Server `predictedMs` yields `decode`; otherwise a preceding `prompt_built`/`llm_completed` span yields `request wall, includes prefill`. Time between requests, including tools and checks, is excluded. Request wall time includes prefill and first-token waiting and is never presented as pure decode time or averaged with decode samples.

A task with mixed timing bases, a provider/model transition, an escalation or no adequate finite span supplies no attributed speed. Non-ok worker returns and runs under one second are omitted. Overflow cannot make an infinite average. A turn-bound observer ignores late callbacks after end/replacement; carried resume rows are not sampled again. The existing incognito checks prevent journal/checkpoint writes while allowing a volatile result. The estimate/probe controls remain separate; this port does not feed the figure into routing, timeout selection, budget enforcement or pricing.

Worker throughput does not establish artifact acceptance: later checks and independent reviewers still decide that. The stable prefix has no diff; changing measurements travel in the delegate result, within its existing data framing.

## Test-first evidence and reproduction

The [before/after record](w402a-fusion-speed-before-after.json) records complete failing test names and their sources. The initial result-line test fails on main. The first source's smoke selection passes seven tests. Before the gate-fix source, three collector/status tests fail; afterwards its selection passes twelve. Before fork adaptations, the corrected source-parent selection has twelve red assertions and three green controls.

A sensitivity correction is explicit: the first mixed-basis fixture finished with `reason: null`, which already classified the row as failed and could make rejection pass for the wrong reason. It now finishes successfully and asserts `status: ok`. The corrected test is red on the separate checkout of `66c132ded` and green on the final implementation; the earlier weaker run is not used as proof of that invariant. The first result-line fixture also emits its initial streaming event, so the first source's queue-wait subtraction can be tested independently before applying the generation-time fix.

Reproduce the behavioral red on a disposable checkout of base main by copying the final `fusion-delegate.test.ts` and selecting `reports measured local speed to the planner`. Reproduce the fork-boundary reds on `66c132ded` by copying the final three affected test files, then use:

```powershell
node node_modules/vitest/vitest.mjs run --maxWorkers=1 src/tools/fusion/worker-result.test.ts src/tools/fusion/leg-speed.test.ts src/tools/fusion/fusion-delegate.test.ts -t 'W40.2a fork measurement boundaries|W40.2a generation measurements|keeps equal model names|does not write late|keeps decode and request-wall samples'
```

All fixtures emit inert events or use disposable local state; they never call a model. The exact final whole-file selection and static checks are in the [verification record](w402a-fusion-speed-verification.json). The Windows manifest scope check runs locally; the complete native Windows core matrix remains a CI check, not a claimed local full-suite result. No timeout or exclusion is widened.
