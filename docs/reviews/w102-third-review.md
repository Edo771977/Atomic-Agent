# W10.2 / PR 339 third review

Status: current
Owner: docs/reviews/

## Corrections and red-first evidence

| Point | Commit | Evidence before correction |
| --- | --- | --- |
| 1. Named data and explicit replies | `9ab9befcd` | The final 24-case matrix fails 18 cases on the original PR head `d8fa1c619`; six controls already pass. The native repair cases force repair with empty content/reasoning rather than an ordinary implicit reply. |
| 2. Malformed arrays and bounded full-text scanning | `e6ca65609` | Nineteen of 33 cases fail before this correction: single quotes, unquoted keys, a call between 20k-character prose spans and a call beyond the structural scan budget. Eight later malformed-reply controls are also green. |
| 3. Final array after open Qwen reasoning | `c46cb3276` | All 16 cases fail before code: four reasoning prefixes, initial/repair stages and grammarSkipped present/absent. |
| Minor: Qwen repair fallback | `7447a12ef` | Five cases raise GrammarError instead of the same neutral reply used by plain/native fallback. |
| Minor: trailing tagged reasoning | `84ee7c725` | Documentation and four characterization controls, no production behavior change. Qwen grammar fixtures close the prefilled reasoning block before the call, as in normal wire framing. |

Tests use executeStep, a fake registered tool, a registry invoke spy and exact provider-request counts. The namespaced bare-object probe registers a fake os.shell.run implementation; it never runs a shell. Recovery remains at most one extra provider request. No stable prompt bytes, grammar production, authority gate, timeout or exclusion is changed.

## Resulting contracts

A name/action shape needs a registered identity or fork tool namespace, plus an argument envelope or flat fields accepted by that tool's descriptor/default schema and argument aliases. Package/person metadata is data. Initial bare objects execute only registered identities. A valid explicit reply owns its literal args.text, including JSON examples and tool-call quotations; only implicit/fallback repair replies are screened for malformed-call disclosure.

The structural recognizer scans the complete text through 256 Ki characters. Larger text uses two ordered key-token searches plus the bounded prefix scan. Quoted-call decoding has a fixed depth ceiling. The scan and fallback token searches stay linear; the existing hostile-text controls remain enabled.

Arrays requiring syntax repair request the existing one-shot repair; a repeated malformed repair array becomes the fixed reply. Array-only fences remain valid. Non-array parse failures can still raise GrammarError. Open Qwen reasoning selects the last balanced, parser-accepted call array reaching the end, instead of treating the first Markdown list, link, code fence or JSON note as the tool body.

## Full-selection findings and preserved fork gates

The first extended run exposed three real regressions: the newly neutral array fallback also swallowed BatchValidationError. The fallback now excludes that error class. Existing tests for mid-batch terminals and the wave-split ceiling pass without changing their assertions.

Other failure-lifecycle fixtures used truncated arrays that now intentionally yield the neutral reply. Those fixtures now use malformed bare objects so they still exercise real parse failure, recovery budgets, failure records and tools-ran state; their assertions are unchanged. The missing-tool streak fixture uses a production array because an unregistered bare object is no longer executable. The explicit-reply and trailing-comma assertions now match the requested contracts, with a separate truncated-array neutral-reply check.

All seven affected files pass **507 tests** after these adjustments. The consolidated tree matches its tested backup after folding each adjustment into the owning problem commit. Production code is unchanged during the final required run.

## Additional first-response boundaries

Four further executeStep probes showed that a registered name with unrelated version metadata could bypass the field check through the initial registered-call shortcut. The first-response shortcut and bare-object format gate now require the same call-shape evidence. The metadata remains a one-request reply on both transports/profiles. Four structured-native probes caught the intermediate need to preserve the authoritative native-call path before inspecting accompanying ordinary prose; that precedence is explicit and restored. Both four-case red matrices are included in the evidence, and all eight are green in the 507-test contract selection.

## Final checks

All four requested checks pass: lint, imports (zero runtime cycles and exceptions), test typecheck (666 existing diagnostics, no new errors) and documentation. The repeated complete required selection finishes with **6,348 passed, two failed and three skipped**. Both failing names reproduce on the exact same main: profile-loader and read-coverage require symbolic links denied by Windows EPERM. The selected three-file main comparison passes 62 tests and fails those same two; subscription sign-in passes here. This is not a second full-main-suite run. **The complete selection is not green.**

All 175 format-admission cases and all five Windows gate-registration cases pass in the final run. No new timeout, exclusion or skip was introduced. See [normalized evidence and failure names](w102-third-verification.json).
