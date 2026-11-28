# W8.1: local content in skill learning (#1804)

Status: current
Owner: docs/reviews/

Wave B review for [fork issue #233](https://github.com/Edo771977/Atomic-Agent/issues/233), following [#201](https://github.com/Edo771977/Atomic-Agent/pull/201) and its [learning contract](../plans/reviewed-skill-learning.md). Both dedicated W8.1/W9.1 checkouts start from updated `origin/main` at `24dc432ad6809a9ee18ebb9526658cceff90b22f`, fetched on 28 November 2026. Verified origin: `https://github.com/Edo771977/Atomic-Agent.git`; upstream: `https://github.com/AtomicBot-ai/atomic-agent.git`. Neither PR is stacked. The canonical project trust document is [src/skills/docs/project-trust.md](../../src/skills/docs/project-trust.md); the old root docs path does not exist.

## Import and fork adaptations

| Upstream commit | Individual cherry-pick -x |
| --- | --- |
| `ab65f26c3a8bcfa0e8b0df4ff23bcf3ba047feef` | `2f3b52c4a` |
| `6276fb8ec6eeef8fc04c90cfdc27ad5051487df8` | `9ef484a58` |

The first source introduces the local tool-to-source classifier and runtime provenance merge. The second adds source-code search and symbol maps. The classifier includes failed reads because an error can quote external text. Sources are deduplicated in first-read order; no arguments, content or user-selected paths are added as provenance labels.

The first cherry-pick conflicts in defaults, skill-format documentation, reviewer/gate code, both test files and exports. The second conflicts in skill-format documentation. These are resolved around the fork's existing behavior:

- All eligible turns still produce **only drafts**, even without outside content. Upstream's auto mode, global target selection, default-on wording, live-saving tests and refresh-on-auto hooks are not reinstated. Existing fork tests remain, with an additional expected shell-source label where appropriate. The source-classifier export is added to the fork's exports.
- The canonical project state, approved-journal checks, byte fingerprints, one-use session-bound TUI challenge and child-process refusal remain in force. No migration or global promotion is introduced.
- Local source provenance is added only to learning metadata. ApprovalGate outside-content taint, B1 policy evaluation, dispatch, scope and egress are unchanged. The prompt data frame is advisory; it cannot authorize an action.
- The fork additionally supplies live `runtimeKnownSecrets` to the shared secret detector. The request, reply, file summaries and candidate text are masked before any clipping or whitespace normalization, and the complete review request is masked before inference. Decoded model JSON fields are checked before shortening the durable reason; JSON escapes cannot hide a credential at that boundary. Before persistence, name/reason/body are checked and a credential-bearing proposal is refused as a whole; the approved bytes are never rewritten. The same check runs at TUI activation and again immediately before installation, covering a credential added after preview. Source labels are masked before metadata persistence too.

The known-secret callback is explicit across runtime, skill review and TUI approval. It reads current configuration at each boundary, independent of Privacy Shield mode. The existing linter's heuristic checks and hub scanner remain additional checks, not replacements. No new tool, permission, approval level, production policy code or prefix entry is added.

## Tests before production changes

`68643a7ee` adds the first regressions before either import. [Named before-results](w81-before-results.json): four source-provenance assertions and two opaque-credential assertions fail on the unchanged implementation, while the crafted-file confirmation invariant and ordinary draft control already pass. The first restricted runner could not persist temporary drafts and produced misleading additional failures; it is not used as a code-regression claim. The recorded rerun used functioning temporary-fixture access and distinguished the six actual missing behaviors.

Reproduce the before-state in a disposable checkout at `68643a7ee`:

```sh
npm ci
npx vitest run src/runtime/composition/runtime-experience-review.test.ts -t 'W8.1|proposes a draft'
```

Those six assertions intentionally fail; the other two pass. Runtime tests use a scripted reviewer. The crafted file includes both closing/opening frame delimiters and instructions to save a skill/ignore rules. Its actual bytes are read into the recorded tool result, its delimiters are escaped, and even a reviewer that returns a create decision produces only an inert draft and no learned journal entry. This proves the independent write boundary, not that a real model always rejects injection text.

## Additional review: clipping must follow secret detection

Five more regressions were written and failed before the final correction: three known-secret fragments at the request/reply/file-summary boundaries, plus two reason-boundary cases (literal JSON and Unicode-escaped JSON). [Named failures](w81-review-regressions.json). The initial adaptation at `559bd47d4` masked the completed prompt and normalized decision, which was too late after a limit had cut an opaque credential. The fix masks each rendered field before clipping/normalization, and inspects decoded response fields before the parser's existing 200-character reason limit. Those limits and the public parser's behavior remain unchanged. No proposal bytes are silently cleaned.

To reproduce those five failures, use a disposable checkout at `559bd47d4`, apply [the review test patch](w81-preclip-tests.patch), then run `npx vitest run src/runtime/composition/runtime-experience-review.test.ts -t 'before clipping|before shortening'`. The final full six-area suite is rerun after this production correction; the earlier broad run is not used as the final verification.

## Invariant coverage

| Required boundary | Behavioral coverage |
| --- | --- |
| Files, commands, code search/maps are external learning data | `runtime-experience-review.test.ts` W8.1 source cases; `experience-review.test.ts` classifier and data-frame cases. Provenance does not mutate the original dispatch-taint array. |
| No creation/update without the person's TUI confirmation | Existing create/patch draft tests and `learn-approval.test.ts`; `w81-learning-security.test.ts` checks no live file before confirmation, marked-child refusal after preview and changed-chat refusal. The crafted-file test demonstrates an adversarial recorded file cannot auto-activate a skill. |
| Approved digest is bound to saved bytes | `w81-learning-security.test.ts` checks exact installed text and `.approved-sha256`; its changed-bytes case refuses the same preview challenge. Existing learned-journal/pending-draft tests cover metadata and changed patch targets. |
| Incognito forms no skill or lesson | Runtime reviewer skip matrix and TUI approval refusal; existing `project-lessons.test.ts` exercises incognito lesson mutation refusal. No lesson writer is changed. |
| Lesson scope and B1 stay intact | Existing project-lesson, worker-lesson and framed-data suites, runtime restricted-folder/provider cases, workspace-skill policy and approval-policy suites. The import changes no lesson/project/policy evaluator or dispatcher. |
| Secrets never enter new proposals | Runtime tests use a synthetic opaque configured credential in the file and malicious reviewer body/reason: the request is masked and no draft/journal persists. Existing linter cases cover recognizable secrets. TUI activation checks a credential newly registered after preview. |

Approval and scoped-journal guards are application checks within the supported launcher flow. Arbitrary same-account code is outside the process-marker guarantee, as documented in #201/B1; this import does not claim OS isolation or model-behavior certification. Known-secret matching has the shared detector's documented heuristics; this is not a guarantee to identify unknown arbitrary strings as secrets.

## Verification

The requested `npm ci`, lint, import boundaries and documentation checks pass. The final full six-area Vitest invocation covers all 767 expected files: **11,569 passed, 19 failed, 17 skipped**. Every failure name reproduces on the exact detached base in the 13 affected files (144 passed, 19 failed, 1 skipped); no branch-only failure remains. Test typechecking reports the same two step-executor TS2345 diagnostics on the base and branch, with no new allowance. [Final verification and named baseline comparison](w81-verification.json). Additional project-lesson tests cover the unchanged lesson boundary. Concurrent-work exclusion paths are absent from this diff.
