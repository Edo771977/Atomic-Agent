# W10.3a: cut location and repeated cuts

Status: current
Owner: src/agent/, src/llm/, src/error-reporting/, src/runtime/

Upstream #1981 follows W10.2b (#365) and W10.3 (#375). All three source commits are imported with `cherry-pick -x`:

| Source | Fork | Purpose |
| --- | --- | --- |
| `0db8f30dee51d23afe53354de0a984dddfd7d382` | `c6366f60c00302ab4663b1d378a957039497dd12` | Cut location, notices, repeated-cut outcome and explicit reporting filter |
| `76e4b016e323bee563dc47818a01643406157441` | `d1629f7c5` | Prefilled reasoning tags and spent-turn wording |
| `c40be7c568fe027f92baa409a2e4d485a5dee0fa` | `47586e6b0` | Source test syntax fix |

The source merge commits are `c50153536e1ea2f1b562325f8c2bd0dfe4f6e4a1` and `e6fd82b3f6d4a9f0db5b0f56a72710570f23cb55`. Their source ranges contain exactly the three commits above. The fork does not have the unrelated upstream `ModelCompletionFacts` field: the port preserves transport, stage, truncation and the original error as cause, without adding that dependency. `b0418be85` adapts its fixture accordingly.

## Behavior and fork adaptations

Cut detection distinguishes reasoning, tool-call arguments and text before parsing or dispatch. The local retry notice may name a bounded cut tool; the external envelope receives only the closed `cut_part` and `cut_repeated` enums. Qwen/Gemma prefill uses the profile's actual framing; a separate reasoning channel leaves content in the answer channel.

Existing budgets remain: one local retry, two cloud retries, six across consecutive cut steps; held/raised caps, full-window recovery, cancellation and provider provenance retain their owners. No new completion or dispatch path is introduced. W10.3's terminal-only summary still has one completion, with no parser repair, continuation or compaction subcall. W10.2's proof against executing a call salvaged from prose remains unchanged.

`4ac721fae` records the immediately preceding cut's repetition flag. Comparing the first and last cut would misclassify cloud sequences loop/plain/loop and plain/loop/loop. The first cut stays in `original` for a refusal of a raised cap. A final repetitive response still has main's `repeating_output` UI cause even when the immediately preceding cut did not repeat; only two consecutive repetitive cuts qualify for the reporting filter.

`c5923d59b` stops the filter at the first canonical `LlmFailure`. Only a truncated `ModelError` with `repeatedCut: loop` is excluded from capture. Generic error wrappers can carry it; a distinct transport, grammar, tool or fresh model failure remains reportable. Trace, events and metrics remain present. Existing opt-in, offline and incognito gates are unchanged. This explicitly ports #1981's repeated-model-loop filter; #1947's repeated-empty suppression remains deferred to W31.

## Test-first evidence

`be4343071` adds 35 contract cases before production changes: 26 fail and nine pass on main `ef4a70493`. They cover cut location/caps, full scrubbed envelopes, retry sequences and actual runtime event routing with a fake reporter. After the three source commits, six failures remain: two consecutive-cut classifications and four wrongly suppressed canonical failures. The two adaptation commits above make them pass. No test-type debt or quarantine allowance is added.

`14a599033` adds three executeStep cases, each checking initial and repair requests. All three fail before the port; all pass after it. Fixtures use registered inert `test.noop`, a dispatch spy and synthetic completions: zero dispatch on a cut, exactly one request initially or two when the repair is cut. No provider, external reporter or command is invoked.

Validation includes lint, imports, test typecheck, documentation, the requested agent/LLM/prompt/error-reporting/Windows-harness suite and affected runtime reporting/event seams. Independent review and exact-head GitHub gates are recorded in the PR and issue #233. The existing cost matrix remains a mandatory gate with its real catalog and unchanged ratio threshold.
