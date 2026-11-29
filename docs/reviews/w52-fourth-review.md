# W5.2 fourth review

Status: current
Owner: docs/reviews/

## 1. One credential catalog for every consumer

The red-first probes reproduced leaks from committed session details, the durable-memory guard, compaction flush, issue reports, ntfy, verify output tails, dataset files, four chat-export formats and Fusion evidence/full-output promotion. Separate valid lesson probes reproduced writes through both activation and principle validation. A registered serve owner was also absent from the durable-memory guard; it now uses the same catalog too.

`knownSecretsFromEnv` is the common compatibility catalog: it includes registered credentials and masking-only configured snapshots even when a caller supplies an explicit environment. The variable stays absent from process.env. Runtime/compressor no longer append duplicate copies of the same sources. Tests exercise the real step commit plus SQLite session save, the compaction store boundary, lesson SQLite store, notification payload, exports and reporting paths. The detector/config/step/flush/lesson selection passes 499 tests after the correction. Protected verify sources were only consumed by tests, not edited.

## 2. Content-aware depth boundary

Three new tests failed before the change: harmless 40-level MCP content with an unrelated GITHUB_TOKEN was removed; an unusable short inferred secret also caused removal; and a known value in a shallow sibling removed an unrelated deep branch. The cutoff now checks only usable known values actually present in that subtree, with the same token-boundary rules as normal masking. An iterative graph walk avoids recursion overflow, terminates on shared/cyclic references and checks raw property names/strings so JSON escaping cannot conceal a credential. Only a subtree containing such a value is withheld. Known values at level 35 and escaped deep property-name probes remain masked. The complete detector/compressor/step selection passes 798 tests.

## 3. Legacy keychain snapshots and one process warning

Both new legacy-keychain tests failed before the change: the warning repeated across reloads/instances and the value never reached the masking catalog. Outside an active serve registration, the loader now reads the legacy owner only into its replaceable masking-only snapshot, never into process.env. The warning dedupe is explicitly process-scoped and contains names only. Failed reads retain the last successful masking snapshot.

A stronger real-startup probe forbids querying the legacy owner from serve. It found a first-config-load window before the serve registration existed. Serve now resolves the state path without loading config, resolves/registers its owner once, and only then loads config (including tunnel preflight), with the same finally release. The fake-keychain suites, all six real startups and launch-runtime-boundaries pass 39 tests; the #327 read-scope case passes too.

An additional denied-keychain probe failed before the unavailable-name warning was filtered: the generic unavailable list repeated the owner name after its one-time notice. Legacy failures now retain their names in the structured result but do not emit that repeated notice; the last successful masking snapshot remains effective.

## Commits and checks

| Point | Commit | Red-first evidence |
| --- | --- | --- |
| 1. Shared catalog | `fea69dcf7` | Configured-value consumer matrix, valid activation/principle lesson probes, persisted step/compaction boundaries and registered-owner memory guard |
| 2. Deep data retention | `7cab797ad` | Harmless 40-level content, unusable short values and unrelated deep sibling were removed |
| 3. Legacy keychain | `23af90092` | Repeated notices, absent masking-only value, denied-keychain retry notices; intermediate first-config bootstrap probe caught a forbidden legacy read |

The consolidated tree was compared exactly with the tested backup. All four static/documentation checks pass with 666 existing test-type diagnostics and no new errors. The final focused run passes 54 tests, including the six real serve startups and all six launch-runtime boundary cases. In particular the #327 outside-read-scope case passes on both this branch and the same main.

## Complete required selection

The exact requested selection (now also including memory and step persistence) completed with **10,221 passed, 28 failed and 193 skipped**. All 28 failure names reproduce on main `624a424f9`: 27 in the selected known-failure files and the real-child Composio spawn failure in its additional isolated main run. The isolated branch Composio rerun passes. The selected main baseline also contains one TUI failure outside this PR selection; it is not a complete main-suite run. No new skip, timeout change or exclusion was introduced. **The complete selection is not green.** See [normalized results and red-first probes](w52-fourth-verification.json).

## Final main integration

Main `96778c9ed` (#331) was merged without conflict after the complete selection above. All four requested static/documentation checks pass again (666 existing test-type diagnostics, no new errors). The affected detector/step/config/compressor/flush/startup/Windows selection passes **2,387 tests, zero failures, one existing skip**; a separate HTTP launch-boundary run passes all **six** cases, including #327 outside-read-scope consent. All six real serve startups pass again. These are focused post-merge checks, not a repeat of the entire selection.
