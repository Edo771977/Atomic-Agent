# W5.2 fifth review

Status: current
Owner: docs/reviews/

## 1. Admit configured snapshots as inferred credentials

Commit `097aea1d3` applies the existing detector minimum length and usable-value admission to dotenv owner snapshots and legacy keychain owner snapshots before they enter the shared catalog. The original value is retained for exact matching only after admission. Explicitly registered active serve credentials keep their verified-value masking behavior, including short keys.

A shared helper reports a discarded weak configured owner once per process across both sources and reloads, using only its normalized name. No value or value-derived identifier is logged. Snapshots still replace prior reads and never restore the environment variable.

The new matrix compares configured ingress with ordinary environment inference for memory admission, text masking, tool compression and a 40-level structured value. It covers both sources and `test`, `x`, `changeme`, numeric/placeholder/plain-word values, padded weak text and a strong opaque sentinel. Before code, **57 tests failed and nine passed**: 56 weak-value/surface combinations and the missing one-time warning failed; eight strong-value combinations and the active-short-key control passed. After code, all 66 new tests pass; the broader detector/consumer/config selection passes **179 tests**.

## 2. Explicit environment contract

Commit `c8232f8c6` clarifies the README contract with the concrete `knownSecretsFromEnv({})` example. An explicit environment only narrows variable enumeration; configured masking snapshots and live registrations remain process-owned catalog inputs. This is documentation of intentional existing behavior, with no production change requiring a red-first test. Existing explicit-environment consumer tests remain covered by the green selection.

## Main integration

Main `0fc735848` (#335 Trash and #336 headless, including earlier #327) was merged before the new tests and code. The only conflict was adjacent CLI README paragraphs: both the serve bootstrap contract and headless run contract were retained. No protected implementation area was edited. The complete requested selection runs against this merged base.

## Final verification

All four requested checks pass: lint, imports (zero runtime cycles/exceptions), test typecheck (666 existing diagnostics, no new errors) and documentation. The exact required test selection completes with **5,641 passed, 23 failed and 37 skipped**. All 23 failure names reproduce on the same main in the selected CLI/HTTP comparison files; no additional failure remains unclassified. The main comparison is not a second complete-suite run and also contains a Composio real-child spawn failure that passes in the complete branch run. No exclusion, new skip or timeout change was introduced. **The complete selection is not green.**

All 66 new regression cases, six real serve startups and six launch HTTP boundary cases (including #327 read-scope consent) pass in the required selection. See [normalized results and exact failure names](w52-fifth-verification.json).
