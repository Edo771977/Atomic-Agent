# W18.1: slide layouts from upstream 1807

Status: current
Owner: docs/reviews/

This is the implementation receipt for #233, not an independent review verdict.
Only upstream #1807 is included. W18.1a #1976, W18.1b #2070 and W18.1c #2071
wait, in that order, for the preceding slice's review and merge.

The isolated branch starts at fork main `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`.
Origin was verified as `https://github.com/Edo771977/Atomic-Agent.git` and upstream
as `https://github.com/AtomicBot-ai/atomic-agent.git`. No matching open PR or
reachable source trailer was found before work. The reservation is in
[#233](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7304978497).

## Source mapping

| Upstream source S | Fork commit | Treatment |
| --- | --- | --- |
| `510e42f868a053da25acb69d7ba182d1c5b29819` | `93b29306d7d51064b912091cf4f7e31f014a7d5e` | Separate `cherry-pick -x`: seven layouts, picker, explicit-layout fallback, overflow notes, preview/result metadata and prompt/schema wording |
| `fe6e5053f44e5b050a06ce58d304999f2bec72f5` | `bb325beb9486925874ffba94df4ace42922e0a41` | Separate `cherry-pick -x`: contract string quoting. TypeScript parsing of S1's contract reports two syntax diagnostics; S2 reports zero |
| Fork adaptation | `b167c9a3756e84f9060063804665092e6a57ff24` | Bounded spec/notes/images/package work, cancellation, approved destination checks and exclusive temporary-file ownership |

The source branch range contains exactly those two S commits. Merge M is
`e5a4c6cd4db8df948a0b1af6da744ee416dcaab0`, with first parent
`634045b8f9096de30e6120a4b2d7f1163100144c` and second parent S2. Original authors
are retained; both original authors and the fork author/committer use noreply addresses.

## Tests before code and fork adaptations

Before either pick, all five initial controls in `pptx-layout-port.test.ts` failed
on the fork base: explicit/automatic layouts, rejecting unknown layout names,
moving overflow off the visible slide, the post-layout notes ceiling and the
aggregate spec ceiling. After both source picks, 64 PPTX tests passed and the
two ceiling controls still failed. Further red controls reproduced excessive
note paragraphs, aggregate images and ignored build cancellation on that port.
An oversized chart label also passed before the PPTX-specific text check.

The expanded-package fixture uses 200 inert slides with highly compressible
notes/tables and two in-memory buffers. It refuses the expanded content even
though its compressed ZIP would be small. Temporarily removing only the total
expanded-byte check makes this assertion fail; restoring it passes. Errors are
explicit and ask the caller to split the deck/slide. No text is silently cut.

`write-pptx-port.test.ts` reproduced three existing writer hazards before their
correction: a file created while approval was pending was replaced; changing the
parent to a directory link redirected the write; and a deterministic temporary
file owned by somebody else was consumed. The port checks canonical parent and
file identity before and after the approval/write waits, uses a random temporary
name opened with `wx`, and cleans up only a temporary file it created.

The registered-tool controls preserve both existing read outcomes: ordinary
outside-scope denial is a refusal result, while a declined state-secret read
throws the approval denial. They check image read taint and create no deck.
The outside-scope fixture is outside OS scratch, which ordinary sessions may
intentionally read. Existing request/declared-input and restore controls remain.
Slide text and notes claiming approval cannot override a real denial.

## Bounds and cancellation

| Surface | Enforced limit |
| --- | --- |
| Slides / bullet input | Existing 200 slides, 40 bullets per slide, levels 0–4 |
| Text / table / chart | Existing 2,000-character ordinary text limit; PPTX chart strings now share it. Existing 30 rows, 12 columns, 12 series and 500 chart points remain |
| Whole spec | 8 MiB UTF-8 text/work budget, including chart labels and a conservative charge per numeric cell, checked incrementally without serializing an arbitrary object |
| Notes after layout | Existing 20,000 characters, plus at most 1,000 paragraphs; overflow is checked after being appended |
| Images | Existing 20 MiB each, 32 MiB per deck; reads themselves are bounded and observe cancellation |
| Package | At most 4,096 generated parts, 8 MiB per XML/workbook part, 64 MiB total expanded data and final ZIP bytes |

There is no model-defined arbitrary shape tree: fixed templates use bounded
shape IDs, and slide/table/bullet counts bound their repetition. XML escaping and
the existing reader's independent ZIP limits remain. No package is opened or
executed by these tests; round trips use the existing PPTX extractor and inert PNG.

The builder yields and checks cancellation between slides. Image reads and the
temporary-file write observe the signal; cancellation is checked after packing
and before publication. Shared JSZip compression itself is not made preemptible;
its work is bounded by the package limits and no cancelled build is published.

## Writer compatibility and remaining limits

The write still uses the fork's filesystem approval/policy funnel, declared-input
guard, read-scope/state-secret decoration, image taint and restore store inherited
from #237. It does not derive consent from document content. The #281 guarded
chat-export renderer and writer are not replaced or imported through another path.

Publication retains the existing adjacent temporary file plus `rename`. It does
not require filesystem hard links. A simulated `link` implementation returning
`ENOTSUP` first exposed that proposed requirement; the final writer succeeds
without calling it. This is API-level compatibility evidence, not a physical
exFAT or network-mount run. The temporary file requests POSIX 0600; on Windows
Node ignores that mode and the directory ACL applies, as documented for the
fork's other output writers.

As with the [281 writer review](b7a-export-followup2.md), this is not isolation
from a hostile process racing the final filesystem operations. A parent or leaf
can still change in the narrow interval after the last check and before rename.
Changed destinations observed across approval or temporary writing are refused;
the previous original filename/restore bytes are not silently reused after a save.

## First independent review: two P2 corrections

The independent Codex review of `c0ebc077f2e9e22144da09da0d823abe1861d2fd`
confirmed the earlier gates and 713 selected tests, but reproduced two additional
invariants. These are regressions distinct from the documented final filesystem
race window and Windows ACL behavior. Each has a separate correction commit and
a permanent control added before its production fix.

| Problem and commit | Observed failure before correction | Corrected behavior |
| --- | --- | --- |
| Cancellation after the final awaited inspection — `40b02a3e6802a1bbb20c7972ff04ef0398c32c05` | `does not publish when cancellation arrives during the final destination inspection` aborted in the last `lstat` after the temporary handle closed, yet returned `published` | Recheck the signal immediately after `await checkDestinationVersion`, before rename. The call rejects and leaves no deck or temporary file |
| Temporary pathname reused after rename — `fdb1c042730c901622cf4347e465281a699f9571` | `preserves a concurrent file reusing the temporary path after publication` injected a sentinel after the real rename. The writer returned success but the sentinel read failed with ENOENT | Successful rename transfers ownership: clear `temporaryOwned` before leaving the try block. A subsequent file using the released pathname remains untouched |

All ten permanent writer-boundary cases pass after these fixes. The reviewer's
external `writer-invariants.test.mjs` was also executed with `node --test` against
the corrected writer: three controls plus both invariants pass, zero failures or
skips. The external reviewer directory and its source files were not modified.
The new head still requires a second independent review and fresh CI; these
implementation checks do not constitute an approval. W18.1a remains waiting.

## Verification

Use Node >=25.7 and `npm ci`. All targeted Vitest commands use one worker and
inert fixtures. The final gate and Windows classification are recorded with the
PR's exact head; no independent approval or merge is claimed here.

```sh
npm run lint
npm run imports:check
npm run typecheck:tests
npm run docs:check
npx vitest run src/tools/os/pptx src/tools/os/ooxml src/tools/os/fs/fs-checkpoint-store.test.ts src/tools/os/fs/fs-checkpoint-targets.test.ts src/tools/read-scope/office-image-taint.test.ts src/tools/read-scope/read-scope-approval.test.ts src/tools/tool-contract-conformance.test.ts src/tools/os/os-tools.test.ts src/agent/tool-resource-class.test.ts src/llm/grammar/build-grammar.test.ts src/llm/provider/openai/strict-tool-schema.test.ts src/prompt --maxWorkers=1
```
