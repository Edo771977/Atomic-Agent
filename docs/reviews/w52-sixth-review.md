# W5.2 sixth review

Status: current
Owner: docs/reviews/

Main `314fa3027` was merged before tests and code, including #338/#340. All three corrections are confined to configured owner snapshots; the registered active serve credential keeps its existing verified-value behavior.

| Point | Commit | Red-first evidence |
| --- | --- | --- |
| 1. Surrounding whitespace | `4394d7138` | All **36** cases failed: nine source/padding combinations across memory admission, text masking, tool compression and level-40 structure. The subsequent selection passed 102 tests. |
| 2. Embedded short usable values | `ed0421753` | **24** cases failed and 168 controls passed in the 192-case matrix. Usable 8-, 10- and 15-character values embedded in identifiers leaked on both sources and all four surfaces. The subsequent selection passed 294 tests. |
| 3. Empty configured values | `00d8d484c` | The empty-owner test failed because a blank value emitted a weak-value notice. Empty/whitespace dotenv and keychain reads now stay out of the masking catalog without consuming the later once-only weak-value notice. |

## Shared inferred-value behavior

The snapshot now stores value.trim() and omits exact. Admission and replacement therefore use the same path as an inferred environment credential: minimum length and usable-value checks, followed by substring replacement. A separate/trailing-space occurrence cannot consume surrounding output whitespace, and a short usable value embedded in an identifier is still masked.

The padding matrix covers keychain LF/CRLF from echo, tabs, spaces and mixed padding; quoted dotenv tabs/spaces retain the existing single-line dotenv syntax. It compares against the environment-inference result captured before loading the configured snapshot. Text/compressor probes include surrounding whitespace, and deep probes carry only the unpadded sentinel at level 40. The boundary matrix includes weak words/numbers, mixed seven-character data, unusable eight-character values and usable lengths 8, 10, 15 and 16, both separated and attached.

Empty or whitespace-only snapshots return before the weak-warning dedupe. The pre-existing generic legacy-entry notice remains separate and name-only; the empty-value change suppresses only the new weak-value warning. Nonempty weak values still warn once across sources/reloads without printing the value. No configured value is copied back to process.env.

## Focused verification

All **326 tests** in the final detector/configuration/consumer selection pass, including the prior weak-value and shared-consumer matrices. The tests continue to check the active short serve registration separately. README and only the W5.2 triage/fork-differences entries describe the updated normalization, substring matching and empty-value behavior.

## Complete required selection before the final memory merge

All four requested checks pass, including 666 existing test-type diagnostics and no new errors. The exact requested test selection finishes with **5,869 passed, 24 failed and 37 skipped**. All 24 failure names reproduce on the same main `314fa3027` in the selected CLI/HTTP baseline files (91 passed, 24 failed, five skipped). That baseline is not a complete main-suite run. No new skip, timeout or exclusion was added. **The complete selection is not green.**

All 228 new parity cases, the empty-value regression, six real serve startups and six launch HTTP boundary cases pass. See [normalized evidence and failure names](w52-sixth-verification.json). A newer memory-consolidation main arrived during the run; its integration checks are reported separately.

## Final main integration

Main `de4b40a0d` (#332/#342 memory consolidation) was merged without conflicts after the complete selection above. All four static/documentation checks pass again, with 666 existing type diagnostics and no new errors. The complete memory area plus shared snapshot/consumer boundaries, runtime memory services, six real serve startups, six HTTP launch boundaries and Windows registration checks pass **1,281 tests, zero failures, zero skips**. These are focused integration checks after the memory-only merge; the full CLI/HTTP selection was not repeated.
