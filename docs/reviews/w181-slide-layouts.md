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

The second independent review was positive on `4b5d9d30cc329dc9ffc03414260cf7ff704f402a`.
Its subsequent CI run `46612136467`, job `142519975433`, had 48,549 passes,
134 skips and one real failure: the historical W10.1 text-contract snapshot was
using the live catalog. The sole diff was the intended PPTX summary change and
the corresponding prefix hash (`de6dcd6c...` to `ae8049f3...`). The snapshot was
not updated or replaced by a current-catalog test.

Shared fixture commit `a3296f1d0f2cb84316811ce77abd95481ed1284a` freezes all 123
descriptors at the pre-W16/pre-W18 baseline `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`.
Extraction used the frozen W16 catalog `7ee26e390c3b1bf251f78465956607f46cc75055`,
omitting only `conversation.history` during extraction, not at test time. Its
serialized catalog SHA-256 is `dc21fb73ca7de7f6ac0a0b4d6898e680011215f79a723941e2af00b55e44da82`.
The complete historical snapshot matches byte for byte, including prefix SHA-256
`de6dcd6c706e5b0504b87c0c00e3d74327fe97f6a289341f683b1bd66f77d374`.

Both ports can import `PRE_W16_W18_TOOL_DESCRIPTORS` from
`src/llm/grammar/fixtures/pre-w16-w18-tool-descriptors.js`; its adjacent JSON is
fixed repository data and every nested value is frozen. Loader follow-up
`e7392be23ef3cd1e900ffa94e849d6c427dcdbb1` uses fixed-file access compatible with
the fork's ES2022 compilation (JSON import attributes are not supported there).
The historical test additionally pins descriptor count and the entire catalog
checksum, with no reads of personal state or real provider calls.

`pptx-catalog-stability.test.ts` separately checks the live PPTX descriptor against
the explicit approved delta from that baseline: full/compact summaries, args
sketch and layout schema only. It checks full and compact prompt bytes, unchanged
prefix bytes across turns, exact OpenAI body serialization and wire name/schema,
and the existing refusal to enable strict nested-tool conversion. It selects the
live PPTX descriptor alone, so adding `conversation.history` in W16 does not
invalidate this control or the historical golden.

Main `13c49e6e77b18b079686eff2412ad6ce31dfd3e7` was integrated exactly once in
`49a02baafa0c726b24123149907e42559eed5ab6`, alongside the functional historical-test
fix. Main's CI Windows timeout changes, tests and other series' documentation
were retained without manual rewrites. The new head requires fresh delta review
and CI; the earlier positive verdict remains tied to its old SHA.

## Windows vision/text historical parity

Run `46618910339`, Windows job `142543330600`, failed 16 cases at the
`vision-text-main-parity.test.ts` reference assertion (13,408 passed, 46 skipped).
The focused unmodified suite reproduced **16 failures / 3 passes** before the
fix. This was another historical catalog input mismatch, not a routing or image
policy change. The historical corpus belongs to
`314fa30274608091cd9b59b8c231870350904388`, not the later W10 baseline by assumption.

A detached checkout of that exact commit executed the catalog export with
disposable state and shared-skill discovery disabled. All 123 descriptors,
including their JSON schemas and order, serialized identically to the existing
immutable fixture (`dc21fb73ca7de7f6ac0a0b4d6898e680011215f79a723941e2af00b55e44da82`).
Only `os.fs.write_pptx` differs from the current catalog: the escaped summary
adds 214 bytes, and the native tool payload adds 456 bytes. These reconstruct
exactly the CI deltas: llama 59,683 → 59,897; native requests 107,180 → 107,850.

The historical test now supplies that complete catalog at its module input,
including matching descriptor lookups. Runtime assembly, prompt builders,
provider routing and real loopback HTTP transports remain production code.
All 19 original cases still compare the complete normalized request hash,
byte count, roles, tools and errors with the original corpus. The corpus blob
remains `6ddcb7cc7da3659759445033a6c1958dd2d6a10d`; no golden or expectation was
rebaselined and no production file changed.

Separately, `vision-real-turn.test.ts` uses the real current catalog and checks
the entire serialized native tool payload on unary and streaming turns, the
current PPTX summary/args and all seven layout enum values. Its existing real
llama, Shield, pixel-read and model-routing checks remain. Together with the
four explicit current-PPTX prompt/prefix/wire tests, this prevents the historical
fixture from replacing coverage of the shipped catalog. W16 can reuse the same
historical module mock and fixture without filtering live `conversation.history`.

Use Node >=25.7 and `npm ci`. All targeted Vitest commands use one worker and
inert fixtures. The final gate and Windows classification are recorded with the
PR's exact head; no independent approval or merge is claimed here.

```sh
npm run lint
npm run imports:check
npm run typecheck:tests
npm run docs:check
npx vitest run src/tools/os/pptx src/tools/os/ooxml src/tools/os/fs/fs-checkpoint-store.test.ts src/tools/os/fs/fs-checkpoint-targets.test.ts src/tools/read-scope/office-image-taint.test.ts src/tools/read-scope/read-scope-approval.test.ts src/tools/tool-contract-conformance.test.ts src/tools/os/os-tools.test.ts src/agent/tool-resource-class.test.ts src/llm/grammar/build-grammar.test.ts src/llm/grammar/text-contract.test.ts src/llm/provider/openai/strict-tool-schema.test.ts src/prompt src/runtime/vision-text-main-parity.test.ts src/runtime/vision-real-turn.test.ts --maxWorkers=1
```
