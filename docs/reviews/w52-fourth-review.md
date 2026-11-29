# W5.2 fourth review

Status: current
Owner: docs/reviews/

## 1. One credential catalog for every consumer

The red-first probes reproduced leaks from committed session details, the durable-memory guard, compaction flush, issue reports, ntfy, verify output tails, dataset files, four chat-export formats and Fusion evidence/full-output promotion. Separate valid lesson probes reproduced writes through both activation and principle validation. A registered serve owner was also absent from the durable-memory guard; it now uses the same catalog too.

`knownSecretsFromEnv` is the common compatibility catalog: it includes registered credentials and masking-only configured snapshots even when a caller supplies an explicit environment. The variable stays absent from process.env. Runtime/compressor no longer append duplicate copies of the same sources. Tests exercise the real step commit plus SQLite session save, the compaction store boundary, lesson SQLite store, notification payload, exports and reporting paths. The detector/config/step/flush/lesson selection passes 499 tests after the correction. Protected verify sources were only consumed by tests, not edited.

## 2. Content-aware depth boundary

Three new tests failed before the change: harmless 40-level MCP content with an unrelated GITHUB_TOKEN was removed; an unusable short inferred secret also caused removal; and a known value in a shallow sibling removed an unrelated deep branch. The cutoff now checks only usable known values actually present in that subtree, with the same token-boundary rules as normal masking. An iterative graph walk avoids recursion overflow, terminates on shared/cyclic references and checks raw property names/strings so JSON escaping cannot conceal a credential. Only a subtree containing such a value is withheld. Known values at level 35 and escaped deep property-name probes remain masked. The complete detector/compressor/step selection passes 798 tests.
