# W42 second review follow-up

Status: current
Owner: docs/reviews/

The [third review](w42-review3.md) supersedes the affected refusal matching and one/two-character credential rules and records current verification.

PR [#306](https://github.com/Edo771977/Atomic-Agent/pull/306); independent branch from main, merged through `eba996c77`. Each correction is a separate noreply commit.

| Point | Commit | Test-first evidence |
| --- | --- | --- |
| Classify before masking short keys | `9f83d61d4` | Nine failures across `short-key-classification.test.ts` and the restored `structured-output-fallback.test.ts` fixture preceded the fix: x/Pydantic, a/temperature, 1/fixed value, whole-token boundaries and exact error propagation with k. Added context-count and tool-schema seam tests also pass. |
| Alphabetic Bearer token | `7000a5db5` | `provider-detail-credentials.test.ts`: the 32-letter Bearer token remained visible before the fix. Tokens of at least 24 letters are now hidden; ordinary authentication prose remains readable. |
| Codex client sentinels | `fb8e802d6` | Two failures in `per-turn-model.test.ts` before the fix: client empty/default pins were admitted. Only trusted Fusion legs can use those sentinels; default/empty/named team and configured model coverage remains intact. |
| vLLM Python repr | `996d71a75` | One failure in `temperature-refusal-formats.test.ts` before the fix: the canonical Python validation repr did not trigger repair. A prompt-location repr carrying temperature in input remains negative. |

The wire error is classified before any credential masking. Temperature lessons, request-size/context counts, structured-output decisions and tool-schema evidence are kept as private control metadata. No raw body is retained by that metadata or exposed on the error. Displayed error messages and parsed string fields are separately redacted; schema pointers used for logs have a redacted display form. Numeric control values remain available without parsing masked prose. Existing admission, privacy, cancellation and physical-request budget boundaries are unchanged.

Known keys shorter than eight characters match whole tokens delimited outside the API-token alphabet; longer known keys retain exact masking. The synthetic structured-output fixture uses k again. The earlier substitution with a longer key did not repair the classifier and is superseded by this correction.

vLLM support reads only its canonical validation prefix (extra_forbidden, body/temperature location, Extra inputs message), without scanning input or ctx. Long alphabetic Bearer tokens are masked at 24 characters. Empty/default Codex pins are admitted only on trusted Fusion legs; arbitrary client pins are still refused before client work. Provider/model and reviewer independence, and the deferred #283 endpoint, remain unchanged.

## Final verification

All four required static checks passed after the merge of main `eba996c77`: lint, imports, test types (666 existing diagnostics, no new errors) and docs. The full required scope completed on Linux / Node 26.13.1: **619 passed (619) files; 8573 passed | 7 skipped (8580) tests**. Command: `npx vitest run src/llm src/local-llm src/runtime src/agent/turn src/tools/fusion --maxWorkers=2`. No files were excluded, and no quarantine or skip policy was changed. The #283 absence guard is included and passed.

This round does not claim a fresh full Windows result. Earlier Windows failures/incomplete attempts remain historical evidence in the preceding follow-up. [Current machine-readable verification](w42-verification.json).
