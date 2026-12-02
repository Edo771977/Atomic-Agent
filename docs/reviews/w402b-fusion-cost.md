# W40.2b: advisory Fusion task cost forecast

Status: current
Owner: src/tools/fusion/

Local candidate after #367 merged as `9ca97b8ab7e9dddabe7cb073c38ad6d4d7db09f0`. This is author evidence for coordinated independent review, not approval. No #1637, #1949 or W34.1 port is started.

## Source and adaptation

Upstream #1636 is one source, `446f859b3cdae0dc64fb46437ec0646bfb631abf` (parent `6d1f14fcd4ae08e592a71fe52f0146c5aa7bab64`), merged in `db6ed436e82ffc8c5c693df292289f5f96fc3279`. Its four-file source chain and the combined merge diff were checked. The merge only reconciles the existing served-model-label import and measurement README paragraph; no extra gate-fix source is omitted. No equivalent forecast module, trailer or competing open fork PR was found before starting.

Tests were committed first in `1e16eb344ce95aeab5177693ed40437a23ccb923`: five permanent delegate cases fail on main for the missing forecast result, and the carried-result control passes. The pure source suite fails to load because the helper is not present. Source import is `815466df0b7a362751a5a857947f40586bf2b2f1`, with `cherry-pick -x`. The source's test file was already committed by TDD, with additional tests; it is not added a second time by the source commit.

Conflicts retained the complete fork delegate and README. Only the source imports, forecast block at the current result stage, details field and README paragraph were inserted. Candidate integration, outcome recording, turn ledger, measured collector and dispatch were not replaced by the old upstream body.

The raw port has seven RED cases (seven controls PASS). The separate fork adaptation fixes:

- Member/model lookup uses `rolePricing.get(legKey(leg))`, retaining two team members on the same provider with different prices and wire model pins.
- A task with an output estimate has explicit nullable forecast/actual amounts. Missing or invalid price is unknown; a known free model can be zero. A service-reported bill can be shown when forecast pricing is unknown. A missing actual usage is never synthesized as zero.
- The fixed upstream model remains approximate: 4,000 frame tokens, four chars/token, 800 output tokens/step, 1..60 steps, linear output growth and assumed cache reuse. Prices are USD per million tokens. Its aggregate token/cache assumptions are retained, but each hypothetical request uses the existing per-request cost helper so long-context thresholds do not apply to a sum. The two-request 4,000/4,800-token case stays below a 6,000-token threshold.
- Carried and confirmation-held results receive no new forecast. Cancellation reports no invented actual spend and starts no extra task. Tasks without output estimates get no new line.

The adaptation's selected tests pass 14/14. The source formatter assertion for a known estimate with missing usage changes deliberately from omitted actual text to explicit `actual unknown`.

## Boundaries and limits

This is result-only feedback, computed from the plan's output/brief inputs and the already-resolved configured leg price. The forecast neither admits/reorders work nor reserves/settles spend. The current usage/billing helpers still own actual recorded amounts; the forecast is not an invoice, observed-model attestation or performance measurement. Cache and token assumptions are approximate, and an unknown forecast is not a free provider. Model switches do not alter any authority from this report.

An exact complement check removes the new imports, report block and details field and recovers the complete original delegate source byte-for-byte. Runtime/agent/LLM sources, R10 collector/capability/clock, window-fit, queued/held timing, budget/settlement/turn ledger, worker runner, receipt/reviewer, policy and C1 profiles are unchanged. No provider discovery, inference, paid eval or new wire/public event occurs. Existing stable prompt builders are untouched.

The new pure test is classified beside the throughput tests as a whole-file Windows critical regression. Only this series paragraph and #1636 triage rows are updated; all other records are retained.

## Reproduction

```powershell
node node_modules/vitest/vitest.mjs run --maxWorkers=1 src/tools/fusion/cost-estimate.test.ts src/tools/fusion/fusion-delegate.test.ts -t 'W40.2b|estimateTaskCostUsd|describeCostEstimate'
```

Run on `1e16eb344` for the pre-source RED and on `815466df0` for the pre-adaptation RED. Final mirati and four static results are recorded in the local delivery receipt; no full global suite is claimed. [Exact names, source mapping and RED/green record](w402b-fusion-cost.json).

## Focused validation history

The 13-file focused selection has 519 assertions: 518 PASS and one HTTP ownership fixture failure caused by the sandbox denying `127.0.0.1` with EACCES, including its matching unhandled fetch error. The complete affected file was then run natively outside the sandbox: 13/13 PASS with no unhandled error. All 519 distinct selected assertions are therefore covered by passing executions across the original 12 green files and the native affected-file rerun; an all-green combined rerun is not claimed. No expectation, timeout or test exclusion changed. This includes the six R10 transport/accounting cases, six window-fit cases, eight manifest cases and existing resume/settlement/turn-budget pricing controls.

## Static gates and checkout controls

All four requested static gates pass: lint; imports (2,905 modules / 12,166 edges / zero cycles or exceptions); test typecheck (5,858 roots, 136 test TSX, 663 known debt diagnostics, no new errors); docs (445 active files, 21 instruction files). Two test-fixture type errors were fixed without adding diagnostic allowances: explicit null modelId and the required director list. The 14 selected cases pass again after those fixture corrections.

The first docs run encountered Windows CRLF conversion of twelve checksum-protected historical archive inputs. Each was verified equal to its Git source after CRLF normalization, then restored to exact canonical Git bytes matching its existing checksum. No tracked archive or expected checksum changes remain. The unchanged diagnostic-text fixture is also read on canonical index bytes. These are checkout controls, not golden recalibration or production edits. Dependencies reuse the predecessor's npm-ci installation via a junction with identical package manifests/lockfile; no dependency was added.

The exact #367 merge's Audit run 46677892488 passed. Its separate Test run 46677892591 is pending at this receipt (macOS green, remaining jobs queued); prior PR success is not substituted for that merge CI. No push or PR for this candidate is authorized before coordinated independent review of its local SHA.
