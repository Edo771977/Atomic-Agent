# W4.2 third review: OpenAI/Azure temperature parity

Status: current
Owner: docs/reviews/

PR [#306](https://github.com/Edo771977/Atomic-Agent/pull/306). Main `31b37ca77` was merged in `1afc0592a`; the triage conflict retains main's completed W4.1 row and this PR's W4.2 row. The LLM README retains both W4.2 transport rules and main's credential-helper/subscription environment boundaries. No protected implementation area was edited manually.

| Point | Separate commit | Fail-before evidence |
| --- | --- | --- |
| OpenAI/Azure temperature refusal and main parity | `ba5b1cfa2` | `temperature-refusal-parity.test.ts` initially had 29 failures. The final 54 cases cover the actual `Unsupported value: 'temperature'` body with a free deployment name in complete/completeStream, message-only and structured param/code variants, a captured main acceptance oracle across every refusal family, both word orders and the 80-character boundary, and prompt/other-parameter negatives. Three additional fail-before cases preserve legitimate request-body diagnostics while keeping appended request echoes negative; the final focused temperature/admission run passed 81 tests. |
| One/two-character credential context | `58520a61d` | All six `credential-context-redaction.test.ts` cases failed before the fix. Numbers and ordinary words now remain readable; Bearer, key=, api_key and Authorization contexts, including structured fields, still hide the known credential. Existing numeric-context expectations were aligned with this explicit change of contract. |
| Exact Codex Fusion sentinels | `117aa9439` | Two `per-turn-model.test.ts` cases failed before the fix: one and two spaces were admitted for Fusion. A further fail-before case also rejects a padded default even when the configured model is default. Only the exact empty string or default sentinel receives that exception. Client refusal and existing team models remain covered. |
| Bearer case/base64 | `f8dbafa01` | Three `provider-detail-credentials.test.ts` cases failed before the fix: uppercase/mixed-case Bearer and a base64 token left visible suffixes. Matching is now case-insensitive and consumes +, / and =. Ordinary authentication prose remains unchanged. |
| Remaining decisions before redaction | `fe3ef3866` | All four `pre-redaction-diagnostics.test.ts` cases failed before the fix. Sampling-parameter, native-message-shape and local bad-request kind/advice now use private fixed decisions computed before masking. Their existing/manual-error paths remain supported; 72 targeted tests passed. |

Temperature matching preserves main's refusal vocabulary and 80-character proximity within selected diagnostic evidence. Structured `param: temperature` with `unsupported_value` or `unsupported_parameter` identifies the refused setting even without a descriptive message. A structured refusal of another parameter takes precedence over echoed temperature prose. Prompt/input echoes and a diagnostic naming another refused parameter do not trigger repair. The test oracle is captured from main `31b37ca77`; its parity corpus describes genuine validation diagnostics, not arbitrary echoed request text.

The model alias is `my-azure-deployment`, so the real unary and streaming regressions cannot pass through a model-name-specific static rule. Both sends remain on the same configured transport. Repair still occurs once, before stream output is committed. Existing policy, egress, offline, project, Privacy Shield and shared-budget tests remain in the required suite; no separate #283 endpoint is enabled.

Private HTTP classification stores only decisions, closed setting names, numeric context data and structural schema evidence; it does not retain a raw body or diagnostic message. New sampling/shape/local-kind consumers read these decisions instead of reconstructing them from masked prose. User-facing messages and logged details continue to use the redacted text. Keys of three to seven characters keep whole-token matching; keys of one or two characters require a credential label, and longer known keys keep exact matching.

## Final verification

After the merge of main `31b37ca77`, npm ci and all four required static checks passed: lint, import boundaries (zero runtime cycles), test types (666 existing diagnostics, no new errors) and documentation. The complete required scope finished on Linux / Node 26.13.1: **634 passed (634) files; 8733 passed | 7 skipped (8740) tests**. Command: `npx vitest run src/llm src/local-llm src/runtime src/agent/turn src/tools/fusion --maxWorkers=4`. The #283 absence guard passed. No test files were excluded and no quarantine/skip policy was changed.

The focused final temperature/admission run passed all 81 tests. The final full run includes all 54 temperature-parity cases, the padded-default guard and the credential/diagnostic regressions. Earlier runs were preliminary; their results are not substituted for the final source verification. This round makes no fresh full Windows claim.

[Current machine-readable verification](w42-verification.json).
