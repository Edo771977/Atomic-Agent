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
| `leg-speed.ts` / tests | Imported; averages use total tokens divided by total observed time. Rounding is confined to display. Fork adds separate timing bases, safe-integer counters and complete-sample checks. |
| `worker-result.ts` | Added generation observation before the existing usage-less early return. Existing `usage`, `localTokens`, billing, file evidence and status logic are retained. The existing options constructor gains an optional injected clock, rather than becoming the upstream function-only constructor. |
| `turn-budget.ts` | Added a measurement map and observer tied to its owning turn. USD holds, request ownership, limits, family counts and settlement methods are unchanged. |
| upstream `outcome-log.ts` | Its ATO-949 implementation is the fork's `outcome-journal.ts`. Only that existing bounded journal gains optional numeric `tokensPerSecond`, enum `speedBasis`, safe provider and opaque observation identity fields. The richer fork `outcome-log.ts`, receipts and acceptance evidence are unchanged. |
| `fusion-delegate.ts` | Existing completion observer records the sample, and the result renders the turn's observations. Fork checks, callbacks, nonce framing, routing and approval services are retained. |
| README / Windows manifest | Guide describes timing provenance and omissions. The original head mistakenly placed `leg-speed.test.ts` in the deferred array despite its review claim. R7 below moves it to critical beside the runner tests and verifies actual exported classification and subprocess arguments. No supplemental entry is reordered. |

The common runner and C1 worker/core/origin/policy files, provider/member configuration, prompt builders, runtime request accounting, session usage history, receipts and reviewer selection have no production diff in this port. W27.1's history/settlement is not duplicated. No inference, paid evaluation, model download or endpoint probe is performed.

## Measurement semantics

Samples identify the configured provider and model, and consistently observed completion model identity, using an opaque internal key and a bounded/path-safe display label with distinguishing fingerprints when shortened. Automatic selectors without an observed identity are omitted. These are observed executions on that route, not served-weight attestation. Server `predictedMs` yields `decode`; otherwise a preceding `prompt_built`/`llm_completed` span yields `request wall, includes prefill`. Time between requests, including tools and checks, is excluded. Request wall time includes prefill and first-token waiting and is never presented as pure decode time or averaged with decode samples.

An incomplete task sample is omitted in full, including a repair/continuation completion without an observable span. Request-wall defaults to a monotonic clock, preserving the injected-clock option and calendar timestamps. A task with mixed timing bases, a provider/model transition, an escalation or no adequate finite span supplies no attributed speed. Non-ok worker returns and runs under one second are omitted. Overflow cannot make an infinite average. A turn-bound observer ignores late callbacks after end/replacement; carried resume rows are not sampled again. The existing incognito checks prevent journal/checkpoint writes while allowing a volatile result. The estimate/probe controls remain separate; this port does not feed the figure into routing, timeout selection, budget enforcement or pricing.

Worker throughput does not establish artifact acceptance: later checks and independent reviewers still decide that. The stable prefix has no diff; changing measurements travel in the delegate result, within its existing data framing.

## Test-first evidence and reproduction

The [before/after record](w402a-fusion-speed-before-after.json) records complete failing test names and their sources. The initial result-line test fails on main. The first source's smoke selection passes seven tests. Before the gate-fix source, three collector/status tests fail; afterwards its selection passes twelve. Before fork adaptations, the corrected source-parent selection has twelve red assertions and three green controls.

A sensitivity correction is explicit: the first mixed-basis fixture finished with `reason: null`, which already classified the row as failed and could make rejection pass for the wrong reason. It now finishes successfully and asserts `status: ok`. The corrected test is red on the separate checkout of `66c132ded` and green on the final implementation; the earlier weaker run is not used as proof of that invariant. The first result-line fixture also emits its initial streaming event, so the first source's queue-wait subtraction can be tested independently before applying the generation-time fix.

Reproduce the behavioral red on a disposable checkout of base main by copying the final `fusion-delegate.test.ts` and selecting `reports measured local speed to the planner`. Reproduce the fork-boundary reds on `66c132ded` by copying the final three affected test files, then use:

```powershell
node node_modules/vitest/vitest.mjs run --maxWorkers=1 src/tools/fusion/worker-result.test.ts src/tools/fusion/leg-speed.test.ts src/tools/fusion/fusion-delegate.test.ts -t 'W40.2a fork measurement boundaries|W40.2a generation measurements|keeps equal model names|does not write late|keeps decode and request-wall samples'
```

All fixtures emit inert events or use disposable local state; they never call a model. The exact final whole-file selection and static checks are in the [verification record](w402a-fusion-speed-verification.json). The Windows manifest scope check runs locally; the complete native Windows core matrix remains a CI check, not a claimed local full-suite result. No timeout or exclusion is widened.


## Independent review corrections (second head)

The [independent review](https://github.com/Edo771977/Atomic-Agent/pull/367#issuecomment-7306813816) found seven issues on `4b133f8817c20e04ed28a7350d9f20deade77a2b` (328 existing tests passed; eight additional reproducers failed). That first head is not approved by the earlier verification record. The original claim that the Windows file was critical was incorrect; the correction below supersedes it.

Updated main `d95703c62b59767e2d1810ac84cb6a5a7fdadf0d` was merged once in `827fc011e273f7fcdf0fa07e50b993a76755f383`. The documentation conflict retained both main's W14.1b paragraph and W40.2; all other test entries and the Windows CI 45-minute budget were retained. No independent evidence file was edited.

| Finding | Dedicated correction | Permanent RED before code |
| --- | --- | --- |
| R1: incomplete continuation/repair sample | `7f632e0eaa22d242f61fe6fc615bdc385f87a7b9` | 3 failures, including real `executeStep` continuation: 16,484 local tokens retained, no partial speed. Measurable zero-output spans still contribute time. |
| R2: observed aliases and colliding safe labels | `b81e292c6f2087a1740aa5cabd777c7595134cb7` | 5 failures: fast/slow behind auto, unknown automatic identity, truncation/path collisions, opaque observation field. |
| R3: journal provider provenance | `c6d6ece191858061c25c5bef814358050fd574d9` | 2 failures: equal cloud model labels on different providers; missing/unsafe provider omits only new metrics. |
| R4: monotonic request time | `24858fc9b4e11e02a5ea358827d56fa73651f9b7` | 1 failure: five elapsed seconds with a three-second calendar correction. Injected-clock controls remain covered. |
| R5: numeric precision and safe counts | `7ca3e8229f7c1e734c9247e7776ffed785310139` | 9 failures: fractional/unsafe tokens, unsafe sum and positive 1/30 tok/s persistence. Only display rounds. |
| R6: orphan speed metadata | `822f149bcc2fb4487d1e2476018e8f19c14d64de` | 6 failures, including real JSONL compaction; legacy fields preserved. |
| R7: executable Windows classification | `b7cfbf5a5ce589bb682017547b9c1204b97bc7e9` | 2 failures: exported arrays and actual gate subprocess arguments, with subprocess execution intercepted. |

[Exact test names and verification](w402a-review2-verification.json) records RED/green selections and the final whole-file run. Reproduce each RED in a disposable checkout of that correction's first parent: copy only its changed test files from the correction, then run one Vitest worker with `-t 'W40.2a R<N>'`. R5's group carries the marker in its suite name. The copied tests have no production imports introduced by later corrections. The R7 execution test invokes the real gate entry point, intercepting only its two Vitest subprocesses; it is not a local execution of the full native matrix. Final whole-file tests exercise the affected implementations without a name filter. No timeout, exclusion or diagnostic allowance is increased. New review and CI are required on the published head; W40.2b stays stopped and this PR is not merged by its author.


## Second independent review follow-up

The [second independent review](https://github.com/Edo771977/Atomic-Agent/pull/367#issuecomment-7307741625) confirmed the seven prior corrections and all 424 tests on `eadd728851ec1c132b23b8435db7ccdb34bdc37e`, then reproduced two residuals. The independent evidence directory remains untouched.

- R8 (P2): `normaliseOpenAiChatResponse` may substitute `openrouter/auto` when the response omits `model`. The collector now excludes automatic selectors before hashing, without changing completion usage or the adapter. A provider-only configured label without a completion identity is also insufficient for telemetry. Four permanent cases were RED before code (the real normalizer through collector/journal, and through delegate/planner, each with configured labels `openrouter/auto` and `openrouter`); the genuinely reported-model/precise-rate control was already green. No provider, policy, budget or pricing behavior changes.
- R9 (P3): optional journal provenance is an atomic provider/identity pair. With either field missing, only the speed metadata is stripped; the rest of the outcome survives. Legacy speed rows without either new field remain compatible. Four permanent cases were RED before code (both half-pairs in parsing and real compaction); valid complete pairs and legacy rows were green controls.

[Exact RED names, code fingerprints and verification](w402a-review3-verification.json). Reproduce R8 by copying its two changed test files into a disposable checkout of `eadd728851ec1c132b23b8435db7ccdb34bdc37e`, then use one Vitest worker with `-t 'W40.2a R8'`. Reproduce R9 by copying its journal test into R8's commit and selecting `-t 'W40.2a R9'`. Both fixes use existing test files, so they add no manifest entries or exclusions. The native Windows matrix remains a CI task.

Publication is held while #351 is open. Only after it merges may updated origin/main be integrated once; any Windows manifest-test conflict must preserve both sets of assertions. No unmerged #351 branch is imported. C1e, W27.1 and #1636 remain outside this work.


## Transport boundary after the #366 integration (R10)

The [independent delta review](https://github.com/Edo771977/Atomic-Agent/pull/367#issuecomment-7310003961) found that closing request-wall only at `llm_completed` included synchronous local history I/O. Unary and streamed reproducers measured 60 tokens in 2.5 seconds instead of the transport's 2 seconds; both had already recorded exactly one history request. The earlier 810-test verification did not cover this combined timing boundary.

The correction adds a private request hook in LlmStreamParams, notified immediately after successful provider completion and before request-budget settlement. A request-local CompletionBoundary captures the collector's registered clock directly, before local accounting and later trace/presenter I/O. Its capability is a private non-enumerable symbol on the existing prompt event: no public event kind, serialized payload or provider timestamp is added. Rebuilt prompts share the request's boundary. The streaming wrapper delegates cancellation/return to the original iterator. History capture/revalidation and synchronous accounting remain in their original paths; a timing observer failure cannot prevent them. Missing starts, mixed bases, automatic model defaults and other R3 exclusions remain unchanged.

Four permanent RED cases before code: unary request-wall, streamed request-wall, delayed downstream event observer, and a throwing timing observer. Two decode controls were already green. The real runtime/store/step tests assert synchronous history has finished before return, one stored request and unchanged token usage, while request-wall samples measure 2 seconds / 30 tok/s. Forged provider fields have no authority; prompt-event serialization and provider requests carry no new measurement field. [Names, fingerprints and focused verification](w402a-r10-transport-time.json). The focused selection follows the changed transport, event boundary, collector and accounting seams, rather than repeating the previous 810 tests. No independent review fixture or unmerged #351 source is imported.


The later #386 main integration preserves both window-fit and R10, with three explicit conflict-hunk resolutions and one-sided semantic RED controls. [Integration record](w402a-main2-window-fit.md).
