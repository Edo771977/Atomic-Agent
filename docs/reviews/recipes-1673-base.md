# Recipe base #1673: inert inspection utilities

Status: current
Owner: src/recipes/

Scope: only upstream #1673 for issue #233. The [current assignment](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7315688996) names this W8 chat; issue comments and open PR searches for recipe/ricette/1673 found no competing owner before porting. Fresh dedicated checkout from `origin/main` at `5fbd35727f2649fde99582715831562105cda4ea`, fetched 1 December 2026. Origin is `https://github.com/Edo771977/Atomic-Agent.git`, upstream is `https://github.com/AtomicBot-ai/atomic-agent.git`. No recipe directory or source trailer existed on that base. [Pinned provenance](recipes-1673-provenance.json).

## Chain, parents and conflicts

| Source | Parent | Individual cherry-pick -x |
| --- | --- | --- |
| `a4685b3f4651a865d86fc9383b88eec6fe387e4d` | `6d1f14fcd4ae08e592a71fe52f0146c5aa7bab64` | `f7c43805b` |
| `453a202b18d90d56325a4ea4f62a432a09e0df20` | `a4685b3f4651a865d86fc9383b88eec6fe387e4d` | `90064c4e5` |
| `2564b0af397bc5b473cda004686899042ca8c8ca` | `453a202b18d90d56325a4ea4f62a432a09e0df20` | `4dc4fb0f7` |

The intermediate merge `5f2092e7b26c524146d03ba4cc929acd3b1c2553` has parents `a13259b51d4e5c3a8d961f1933c3807315f5ba71` and `453a202b18d90d56325a4ea4f62a432a09e0df20`. Its recipe directory and recipe command/test payload are identical to the second parent. The third source is a child of `453a202b1`, **not** of that merge. Importing the merge too would duplicate the first two changes and mix unrelated upstream history. No merge cherry-pick is made.

The first import conflicts only in root instructions and the CLI guide. The fork's existing instructions, CLI boundary, commands and documentation remain, with one recipe-guide pointer and one inert-command paragraph added. Its original tests were staged in the test-first commit before production code and remain present. Later source imports apply separately without conflict. No configuration, role, shell classifier, ApprovalGate, policy or #351 runtime implementation is changed.

## Observed REDs before production changes

[Named phase results](recipes-1673-test-first.json) preserve the distinction between collection and behavioral failures:

- Tests were written before the first import (`8314499e6`). Main fails the descriptor assertion and collection of absent recipe modules; that is absence evidence, not proof of an enabled implementation's safety.
- After the first source, 27 format tests pass, while three suites cannot load the raw hidden-character regex: its literal Unicode line separators produce an unterminated-regex parse error. The third upstream source supplies escaped code points and closes that actual load failure; it is not merely credited as a cosmetic fix.
- With the complete three-source candidate, 71 assertions pass, 24 fail, and the real POSIX FIFO case is skipped on Windows. The failures cover child file reads, nonlocal sources reaching a reader, special/changed descriptors, actual growth bounds, malformed UTF-8, stalled stdin, terminal output, inherited-name link keys, cyclic YAML and lone surrogates. Positive controls retain ordinary files, exact byte limits, supplied text, link round trips and upstream checks.
- The native runner's first JSON failure had a generic stack, **not a timeout**. Its isolated default-reporter rerun completed in about three seconds and shows `expected 1, received 0`. OS attestation had restored the child marker, but the upstream recipe reader still accepted the file. The stdin control passes. This confirms the missing read refusal rather than claiming the #351 process proof was broken.
- The special-file assertion was refined to require refusal before **reading**, allowing either safe metadata order. It fails again before the fork reader. One further malformed parameter-key test fails with `Cannot convert object to primitive value` before its targeted validator correction. A later unknown-YAML-tag test proves the library emits a process warning outside the report; document parsing now rejects errors/warnings before conversion, with the original alias expansion limit retained. The multiple-document refusal remains a positive control; no silent parser mode drops syntax errors.

To reproduce the behavioral candidate in a disposable checkout, use `8429761f0` (all three source imports, test-only refinements). Run `npm ci`, then the recipe and recipe-command test files. The [review test patch](recipes-1673-review-tests.patch) additionally supplies the final memory-bound assertions and malformed-key regression. Run the new malformed-key case on that candidate before the validation fix. Reports include every phase rather than substituting a later green run for RED.

## Fork adaptations and evidence

| Boundary | Adaptation / test |
| --- | --- |
| Inert utilities | Only `recipe check|link` is registered after the existing #351 pre-dispatch boundary. No handler opening, chat creation, send, installation, inference, tool execution, trust persistence or configuration/role mutation is wired. Rendering is one-pass literal substitution. The report states inspection-only; `willDo` describes a hypothetical compatible client, not an action performed here. |
| File authority | A tool child may use supplied stdin/self-contained links; file inputs are operator-only before **any** reader, including injected readers. A CLI cannot reconstruct the parent's read-scope/declared-input capability. Native runner tests erase the environment and prove #351 restores the marker, file refusal still occurs, and supplied stdin still works. Existing #351 tests also run. This does not isolate arbitrary same-account code. |
| Bounded physical reads | Nonblocking open, fstat regular descriptor, initial size cap, one fixed 32 KiB + 1 buffer, bounded incremental reads and finally-close. A file growing after the descriptor snapshot is refused without an unbounded whole-file read; a zero-size regular snapshot still reads bounded actual data. UTF-8 must round-trip without replacement. |
| Stdin | Bytes are counted across chunks, completion is bounded to ten seconds, and all listeners/timer are removed on completion, error or timeout. A test reader also has the deadline; it cannot bypass the child-file refusal. |
| Local transport | Non-recipe URI schemes and raw UNC/device path spellings are rejected before invoking a reader. Links contain their data; no fetch, socket or OS URI-opener is called by recipe utilities. Ordinary operator filesystem mounts remain OS behavior; no mount-locality guarantee is invented. |
| Schema / parser | The original refusal of settings/model/tools/approval keys remains. Link keys require own membership, so constructor/toString-style names are rejected. Cyclic version metadata and non-string parameter keys do not recurse/stringify unsafe objects. Unpaired surrogates are refused before URI encoding. |
| Terminal integrity | All hidden characters in human reports are rendered visibly, including beyond the detector's per-field reporting cap. Controls in read errors are escaped. JSON escapes non-ASCII code units and decodes to the exact original recipe; no silent text rewrite or new approval hash is introduced. |
| No auto-trust | `scanId` remains a deterministic content/findings identifier only. It is neither a signature nor person confirmation. Any later runtime turn independently retains B1, approval, dispatch, read/input scope, cancellation and provider rules. |

The base scanner's original heuristic remains. There is no `bare-host.ts` and no import of #1810 or #1919. Those are separate series only after this base is reviewed and CI passes. No UI, gallery, saved-recipe state or person-confirmation flow is enabled by this PR.

## Verification

During a supplemental affected-area run, the first native recipe case reached its unchanged 30-second limit while other gates were active. The isolated rerun, with the same code, loader and timeout, passed both native cases (3.9 and 3.5 seconds). This is retained as a timing failure, not rewritten as a behavior RED or hidden by a new skip. The final serial verification and any baseline comparison are recorded separately.

[Final verification](recipes-1673-verification.json) records successful `npm ci`, lint, imports, test typecheck, docs and build; the compiled check/link smoke also passes. The final serial recipe run has **98 passed, 0 failed, 1 skipped** (8 files). The broader selected run collected all **244 expected files**: **5905 passed, 11 failed, 36 skipped**. All 11 failing file/test names reproduce on the pinned base (6 existing files, 76 passed / 11 failed / 4 skipped); there are no branch-only failures in that comparison. The broad run began before the final YAML regression additions; the serial run supersedes every recipe file at the committed source. The policy mutation case times out at its existing 15-second limit on both snapshots; Windows ACL/module loading, CRLF/path and other existing CLI failures are not called green. No test threshold, existing assertion, role, policy or CI exclusion is weakened. A real POSIX FIFO requires Linux CI; its Windows skip is explicit and is not reported as native FIFO coverage. The deterministic special-descriptor and real growing-file tests run on Windows. The final SHA is supplied for independent review and CI; this task does not merge the PR.

## Independent review fixes

The [independent review on d14134f3d](https://github.com/Edo771977/Atomic-Agent/pull/412#issuecomment-7317404244) found two remaining content-integrity defects. YAML collection keys could emit a process warning during `doc.toJS`, after the document-warning check, exposing untrusted document content outside the JSON report. `URLSearchParams` could replace invalid percent-encoded UTF-8 with U+FFFD and return an altered prompt.

Test-first commits `60a6b0329` and `d74214243` preserve both reproductions and the final asynchronous stderr fixture. Before the fix, the three review files have **22 passed / 17 failed**. The failures include actual subprocess stderr containing the synthetic collection key, nested/aliased collection keys, invalid UTF-8/percent escapes across recipe link values, and raw unpaired surrogates. The valid Unicode control already passes, including a deliberately encoded U+FFFD, astral characters, plus signs and percent signs.

Fix `3208f09db` enables YAML string-key validation before conversion without silencing errors or changing the alias bound. Links validate raw Unicode and percent-encoded UTF-8 before either permissive URL conversion; the validation result is discarded, preserving ordinary URL form semantics and valid original text. Config, roles, #351, policy, approvals and dispatch remain untouched.

The final affected run passes **116 tests, 0 failures, 1 Windows FIFO skip** across 9 files, including actual stderr and both real #351 process cases. Lint, imports, test typecheck, docs, build and compiled check/link smoke pass. [Named RED/GREEN evidence and gate results](recipes-1673-review-fixes.json) supersede the earlier recipe counts; the earlier broad-suite and pinned-base comparison remains historical evidence. No existing threshold or CI exclusion changes. The initial synchronous subprocess fixture had launch errors; those are not treated as behavior evidence, and the final asynchronous fixture is proved red on the previous parser before its green run.
