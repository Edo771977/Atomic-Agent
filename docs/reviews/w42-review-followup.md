# W4.2 review corrections

Status: current
Owner: docs/reviews/

PR: [#306](https://github.com/Edo771977/Atomic-Agent/pull/306). Merged main `9b5e72d43` in `51232d5da`, then the updated main `d9a07c016` in `6f9f72874`, preserving main's triage/documentation and W4.2's own rows.

| Point | Separate commit | Test-first evidence |
| --- | --- | --- |
| Codex entry/team models | `6b83a9e7d` | Six failures in the restored Codex `per-turn-model.test.ts` preceded the fix. Coverage includes `codex:default` without an entry model, an empty model, a named team reviewer and refusal of arbitrary client models. |
| Real temperature refusal formats | `65017ad6e` | All six `temperature-refusal-formats.test.ts` cases failed before the fix, using `OpenAiProvider.complete`: Azure request-argument errors, Pydantic/vLLM `loc` validation, plain `Extra inputs` messages and three prompt-echo negatives. |
| Short known keys / Bearer prose | `1dec1d71d` | Three failures in `provider-detail-credentials.test.ts` preceded the fix. Explicit short credentials are masked; ordinary Bearer-authentication prose remains readable; plausible echoed tokens remain masked. Two older assertions that explicitly required revealing a short configured credential were updated in this same commit. The full Linux run also exposed two structured-output assertions using `k` as their credential while expecting its literal occurrence in ordinary error words. That fixture now uses a realistic distinct key, preserving its exact non-refusal propagation assertions; all ten structured-output tests pass. |
| Contract-probe resend ceiling | `7b9ae9229` | Documentation-only clarification: one temperature repair per rung (forced/auto/control), at most six physical requests. The key-check allowance remains global, unlike the probe's per-rung allowance. |

Codex's `default` sentinel and an empty model mean the entry's own model. Trusted Fusion role/team model pins are admitted before the client-turn refusal; team membership cannot authorize an arbitrary client override. Other providers retain known-model admission, and worker/director/reviewer configurations stay independent.

Temperature learning reads known error-envelope fields and structured validation locations, excluding request echoes and validation `input`/`ctx`. Quoted prompt text is not a field refusal. The same parser serves chat and auxiliary calls; both retain the single repair at their existing boundary. Status 400 remains required.

Actual Linux verification with Node 26.13.1 passed **31 tests** across the two per-turn files, refusal formats, probe admission/privacy and credential redaction. Existing #283 absence coverage remains part of the required runtime suite. No worker/profile implementation was changed by W4.2; those changes enter only through the requested merge of main.

## Final verification

After merging updated main `d9a07c016`, all four static checks passed: lint, import boundaries, test types (666 existing diagnostics, no new errors) and documentation. The entire required test scope, including `src/tools/fusion`, completed on actual Linux / Node 26.13.1: **618 passed (618) files; 8551 passed | 7 skipped (8558) tests**, using four workers without excluding files. #283 absence coverage is included and passed. No skips or quarantine changes were introduced.

The default and serial Windows attempts were stopped without a final summary while candidate-workspace tests were slow. These attempts are not reported as a completed green suite. The isolated runtime catalog passed all 36 tests; candidate skill-trust cases also passed on both the branch and unchanged main. The full Linux run supplies the complete post-merge verification.

The first Linux run exposed two exact-message assertions using the one-character credential `k`. Both were corrected by using a realistic distinct fixture key, preserving the fallback assertions. The complete final rerun above includes them. [Machine-readable verification](w42-verification.json).

The [second review follow-up](w42-review2.md) supersedes the affected identity/redaction rules and records current validation.
