# W18.1c: PPTX text fit and four additional layouts

Status: current
Owner: docs/reviews/

Implementation receipt for #233, awaiting independent Codex review and
coordinated merge. This ports the three core #2071 source commits. Canvas,
bridge, desktop UI and new tool IDs are excluded. The four named layout values
are included, as clarified by the coordinator: they are options of the existing
PPTX tool and require consistent parser, descriptor and schemas.

## Base and source chain

Predecessor #392 merged as `ea9fdf9cd73b7005b279a07552e85720db8d67af` after
independent review. Its post-merge [Test](https://github.com/Edo771977/Atomic-Agent/actions/runs/46666053739)
completed with all nine jobs successful, including Windows and all three W10.2
transports; [Audit](https://github.com/Edo771977/Atomic-Agent/actions/runs/46666053741)
also succeeded. These are separate from the predecessor's PR checks.

Only after those outcomes, a fresh dedicated checkout
`codex/w181c-text-fit-2071-20261201` started from updated `origin/main`
`5fbd35727f2649fde99582715831562105cda4ea`. Origin is
`https://github.com/Edo771977/Atomic-Agent.git`; upstream is
`https://github.com/AtomicBot-ai/atomic-agent.git`. No matching reachable trailer,
reservation or open port was found. [Reservation](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7315372081).
Clean `npm ci` installed 557 packages, using the checked-out lockfile.

The actual source DAG merge is `d867160c9b3b152dbaac0125948191ea0db671c3`, with
parents `a849f113181b8867f66fe8e88d58ec9988255ecd` and
`c135e0ec3f5a1001783aed4da50cf423795cee46`. Its first-to-second-parent range is
exactly the three S below, with no additional INT/gate-fix commit. All fifteen
per-file feature edits match the combined source range. The closed PR metadata
instead exposes test merge `a3c6cf9d…`; it was not mistaken for the actual M.

| Source S | Actual `cherry-pick -x` in fork |
| --- | --- |
| `d56f2cfaaaf7d2829c095f5cfef056989d30a77f` | `3193c8f33229d94384aee1c141627582f562b7da` |
| `7d338c126c8eefff6c6fefee42ad0c346fb49759` | `a61784907fba3b4a17e4334d95d4188cf02d9f21` |
| `c135e0ec3f5a1001783aed4da50cf423795cee46` | `89e9d7c59c340b168f03db9e1d2e6bcee4e53d2d` |

Nadia Rodionova's upstream noreply author is retained; fork commits/committers
use the configured noreply address. Separate adaptations are
`1c5daf7517cb6207a974d372703fd6e327075553` (closed private preview allowlist)
and `60096ac902555c7305345b4ef8be02eb0601eb9a` (actual table-caption font).
Final protocol/catalog/manifest evidence is in a separate fork commit.

## Reconciliation of all fifteen source files

| Source area | Fork treatment |
| --- | --- |
| `src/tools/os/README.md` | New fit/layout documentation retains private post-approval previews, bounds and publication distinction |
| `pptx/pptx-build.test.ts` | Source table-layout expectation retained |
| `pptx/pptx-build.ts` | Pass the real slide index to layout selection; existing signal/yield, package budget and private collection retained |
| `pptx/pptx-contract.ts` | Four enum values and source descriptions on the existing tool; role/resource class and tool name unchanged |
| `pptx/pptx-layout-render-extra.test.ts` | Source XML, shape-ID, extractor, fallback and timeline controls retained |
| `pptx/pptx-layout-render-extra.ts` | Section/comparison/timeline/table rendering, using escaped XML and existing shapes |
| `pptx/pptx-layout.test.ts` | Source measurement, selection, comparison side fit and fallback controls retained |
| `pptx/pptx-layout.ts` | Source automatic/named selection and fitting; fork notes checks retained before and after overflow |
| `pptx/pptx-slide-progress.test.ts` | Both comparison headings plus the fork's actual writer/private-scope cases retained; no host callback restored |
| `pptx/pptx-slide-progress.ts` | Source per-side thumbnail selection runs inside bounded raw capture; validate selected right-hand text too, then mask whole strings at drain before clipping |
| `pptx/pptx-slide.ts` | Route the four renderers and use extracted table helper |
| `pptx/pptx-table.ts` | Existing table rendering moved to its own module, avoiding a runtime import cycle |
| `pptx/pptx-text-fit.ts` | Estimated wrapped height, per-side comparison fit; table caption uses its actual inherited font size |
| `pptx/pptx-text-measure.test.ts` | Source width/wrap/hard-break/long-word controls retained |
| `pptx/pptx-text-measure.ts` | Bounded character-width estimate, no font service or external execution |

Paths beginning `pptx/` above are under `src/tools/os/`. Conflicts were confined
to the OS guide, layout imports/fit and preview code/tests. They preserve the
fork's notes budgets and private scope. The first local resolution briefly
contained conflict markers; that unpublished commit was corrected before the
next pick. Its collection failure is not counted as a behavioral RED.

## Failing controls before corrections

| Before code | Evidence and correction |
| --- | --- |
| Fresh main | Thirteen behavioral assertions failed in `pptx-text-fit-port.test.ts` and `pptx-catalog-stability.test.ts`: automatic/named layouts, wide versus narrow letters, both comparison sides, expected current descriptors and grammar/parser alignment. All subsequently pass |
| After S1, before S2 | The permanent uneven-comparison control rendered `bullets` instead of retaining both comparison sides. S2 fits columns independently and preserves overflow in notes |
| After S2 and the separate private allowlist, before S3 | Private preview contained only `Before` and five left points; the second heading and right point were absent. S3 retains each heading and its first two points |
| After all S, before caption correction | Two 45-wide-letter captions stayed on the table (`moved: 0`) because fitting used 18 pt while rendered body text inherits 24 pt. The corrected fit reports one moved bullet, keeps the first in slide XML and the second intact in notes |

The live catalog expectation is explicit and independent of production contract
constants. The four names are legal arguments of `os.fs.write_pptx`, whose native
wire name remains `os__fs__write_pptx`. Normal and optional strict argument
grammars retain the array root; the existing nested native strict-schema posture
is unchanged. Current prefix/prompt/wire bytes match the approved static delta
and remain stable across turns, in both full and compact projections.

The complete immutable pre-W16/W18 descriptor fixture and historical text/vision
goldens remain byte-identical. No historical snapshot was regenerated or filtered
to hide the current descriptor change. No grammar engine, root or tool-ID rule
is changed by this port.

## Preserved boundaries and limits

The entire `write-pptx-tool.ts` is byte-identical to base, SHA-256
`8e9f3a8f9730b48f2237162be9fbfdd175bcc8d41d9bdbc14fa159636d13c8e3`.
The private Office scope, HTTP completion handler and progress drain are also
unchanged. Approval, approved destination, declared inputs, image read-scope/
taint, restore, cancellation after the final awaited inspection and temporary
ownership release therefore retain their existing code and executable controls.
No hard-link requirement or new writer path is introduced. Existing filesystem
race/Windows ACL limits remain those recorded for #364/#384/#392 and the guarded
[#281 writer](b7a-export-followup2.md).

Layout or document text grants no authority. Real writer tests reject a denied
deck even when its new layout/title says `APPROVED`. Only the separate receipt
attached after completed publication can create a file card. Private previews
remain post-approval, request/chat/birth/call-bound and freshly authorized, with
masking before clipping. Comparison selection does not bypass count/raw/wire,
UTF-8, current-secret, cancellation/revocation or late-result guards. Ordinary
events, other streams, provider requests and logs gain no progress payload.

Existing limits remain: 200 slides, 40 input bullets per slide, 2000-character
ordinary text/chart labels, 8 MiB aggregate text, 32 MiB aggregate images, notes
at most 20000 characters/1000 paragraphs after overflow, 8 MiB non-media parts,
64 MiB expanded package and 4096 parts. New XML controls check unique shape IDs,
at most 24 shapes and finite nonnegative geometry within the actual page for
the largest new layout variants, including six timeline steps. Oversized new
layout input and overflow reject rather than silently truncating data.

Fitting uses approximate character advances and margins, not measured font
outlines; viewer/custom-font differences remain. Source first-bullet/autofit
behavior is retained. No PowerPoint/Keynote/LibreOffice visual run is claimed.
XML validation, geometry, extractor round-trip and exact slide/notes contents
are executable evidence; they do not substitute for a native viewer check.

## Verification

Initial complete PPTX selection: **120 passed in twelve files**. Subsequent
new-layout HTTP and bounds selection: **25 passed in two files**. Selections
overlap the final seam run: **360 passed in 35 files**; counts are not added
as distinct coverage.
Fixtures use actual builtin writers, temporary state, a fake offline provider
and loopback-only fetches. Owner/named roles/launch/incognito, two streams/two
chats, same-chat FIFO, deny/error/cancel/revoke/birth/withheld, masking/framing/
Unicode, backpressure and separate publication receipts remain exercised.

Four static gates, final focused seam results and exact published head are
recorded in the PR. All four new test files are whole-file Windows critical
entries beside the PPTX group; prior entries, quarantine and timeouts are
unchanged. The existing current-catalog control is also a whole-file critical
entry there. No additional global local suite or paid provider is used. Known
Windows broad-suite failures documented by the predecessor are not claimed
resolved or green by these focused selections.

At preparation, open #406/#405/#404/#403/#402/#401/#400/#397/#395/#393/#387/
#382/#378/#367 contain no duplicate port. Intersections are only guides, triage
and Windows manifest, with no changed production module shared with this slice.
Only pertinent series/triage rows and this receipt are updated. The final PR
records reconciliation with current main and any actual merge conflict.
