# W18.1b: request-owned PPTX slide previews

Status: current
Owner: docs/reviews/

Implementation receipt for #233, awaiting independent review and coordinated
merge. Only upstream #2070 is included. #2071 remains unstarted until this
slice merges. Predecessor #384 merged as `b30429a071f6c829244807decbb6a21885539694`
after independent review and nine successful gates.

## Source and checkout

Origin is `https://github.com/Edo771977/Atomic-Agent.git`; upstream is
`https://github.com/AtomicBot-ai/atomic-agent.git`. The dedicated
`codex/w181b-slide-progress-2070-20261201` checkout started from freshly fetched
`origin/main` `b30429a07`. No matching reachable trailer or open port existed.
[Reservation](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7311476391).

Upstream PR #2070 has one S, eleven files and merge
`a849f113181b8867f66fe8e88d58ec9988255ecd`, whose parents are
`cd3cda640564d9ca9036f56cd081c3923f053cbf` and S. The merge names conflicts in
bootstrap, catalog and OS registration. All eleven per-file feature additions
and removals in S and M match exactly; surrounding upstream context differs.
Their patch IDs are therefore recorded separately, not claimed equivalent:
S `716e74e304adea235da9a79f9034e24625dd175d`,
M delta `4d9d2812007290dc18dab50fb2e30eff95b6563e`.
There is no additional S/INT/gate-fix commit in this PR's chain.

| Source | Fork | Treatment |
| --- | --- | --- |
| `90567fc417d7ecc575a59557f49afacc3d1b4ae0` | `03b265a3efe2cf665eb141f198de5c270deb0431` | Actual `git cherry-pick -x`; Nadia Rodionova's upstream noreply author retained, fork noreply committer |

The security adaptation is a separate commit. Pick conflicts preserved the
fork's runtime/security resources, registered-tool return value, builder signal
and protected writer. All eleven source areas are reconciled:

| Source file | Final treatment |
| --- | --- |
| `src/agent/agent-contract.ts` | No net change: a public serializable event cannot attest a private preview |
| `src/http/openai-chat-completions.ts` | Opt-in request owns a bounded pull drain; public PPTX progress objects are ignored |
| `src/http/tool-update-slide-frame.test.ts` | Forged PPTX event refused; other tools and opt-out behavior retained |
| `src/runtime/bootstrap.ts` | No net change: reuse #384's explicit request/FIFO scope instead of adding a global emitter |
| `src/runtime/composition/runtime-tool-catalog.ts` | No net change: existing dependency propagation and security resources retained |
| `src/tools/os/README.md` | Documents actual scope, approval, bounds, drops and delivery distinction |
| `src/tools/os/index.ts` | No net change: no global callback or duplicate registration path |
| `src/tools/os/pptx/pptx-build.ts` | Collect actual laid-out slides into the trusted call capability; existing yields, signal and budgets retained |
| `src/tools/os/pptx/pptx-slide-progress.test.ts` | Pure preview controls and actual writer progress retained through the request scope, after approval |
| `src/tools/os/pptx/pptx-slide-progress.ts` | Closed bounded projection; fresh whole-string masking precedes normalization and clipping |
| `src/tools/os/pptx/write-pptx-tool.ts` | Supply call capability and release after real approval/destination check; publication receipt remains post-IO only |

## Tests before code

The two source tests were copied onto main before the pick: one HTTP assertion
failed, one passed, and the missing preview helper caused a collection error.
The latter is a collection RED, not a behavioral failure. After the source pick
all seven source tests passed. Before adaptation four permanent fork controls
failed on that pick:

| Failing control | Observed source behavior | Adaptation |
| --- | --- | --- |
| `pptx-progress-security.test.ts`: complete secret before clipping | Secret prefix survived the thumbnail clip | Mask whole text using current secrets at drain, then clip |
| Same file: UTF-8 emoji byte bound | Title used 162 bytes, exceeding 96 | Bound bytes and characters; iterate whole code points |
| Same file: approved invocation capability | `collectSlide` did not exist | Reuse explicit #384 request/call scope and hold previews until approval |
| `http/pptx-progress-security.test.ts`: forged public event | Arbitrary slide and private label reached SSE | Ignore public PPTX `tool_progress`; only private call queue can emit previews |

Further permanent controls exercise actual writer failures after approval,
separate publication receipts, count/raw/wire budgets, current-secret changes,
control characters, emoji, generation reuse and late data. HTTP uses the real
writer with a fake offline provider: two chats/streams, same-chat FIFO, owner,
named roles, launch's existing six routes, incognito visibility, no opt-in,
non-streaming, deny/build error, revoke/cancel/birth/withheld, and a live ordinary
event subscription with a later barrier. Every outbound fetch outside loopback
is refused. No personal state, real provider or paid service is used.

## Ownership, bounds and limits

The existing explicit scope travels through runTurn, FIFO, loop, step, batch and
the builtin invocation's ToolContext. It binds the request, chat/birth, step,
batch position, invocation generation and signal. No global emitter, ambient
capability, new route, owner authority, launch route, provider field or grant
is introduced. No file is read to construct a preview. Existing dispatch,
read-scope/taint, input protection, restore, Privacy Shield and usage accounting
remain in force. The progress path performs no additional accounting.

Only real layout facts enter a bounded private queue. Producer collection and
approval marking perform bounded memory work; they call no host observer,
transport, masker or authorization callback. HTTP pulls at most eight updates
every 25 ms and flushes the remaining bounded matching batch before an ok call
result. Fresh auth, visibility, stored birth and serve-egress checks precede
each drain. Once a failed authorization is observed the scope closes
permanently. Abort, finish, generation replacement and close drop pending/late
data. End-of-turn disposes both timer and queue.

Whole title/subtitle/bullet strings are masked before control/whitespace
normalization and clipping. Text is capped at 80 UTF-16 units and 96 UTF-8 bytes
without splitting code points, with at most six bullets. Only known layout,
theme and visual tags, numeric index/count/moved and an optional six-hex accent
survive; metadata altered by masking is omitted. Notes, image paths/bytes,
table cells and chart values never enter the projection. Labels use already
masked/clipped text; JSON serialization treats framing text as data.

Each request admits at most 200 previews and 2 MiB cumulative raw projection
bytes, at most 64 KiB per raw entry. Projected updates are at most 2 KiB, complete
JSON frame payloads 4 KiB, and cumulative emitted JSON payload bytes at most
256 KiB (SSE framing adds fixed bounded overhead for at most 200 events). Invalid or
unrepresentable previews are omitted without raw logs. Backpressure or transport
failure retires progress instead of waiting, retrying or failing the writer.
The trusted Node transport is synchronous; this mechanism bounds its calls and
payloads, and cannot preempt arbitrary broken host code running in the process.

A preview describes layout work, not delivery. It is withheld before approval
and on an earlier build/deny failure, but an approved write can still fail
during later IO after a preview. Only #384's separate receipt attached after
real successful publication can create the Office file card. Progress never
calls the receipt's attach operation or trusts args/summary/MCP results.

The writer's protected span matches #384 byte-for-byte after removing exactly
the added builder capability argument and approval-release line. Its normalized
SHA-256 remains `0d90c35785546d97459980f36ddd4aff5ce0fca5529e86decd1ae20b18a77014`.
The unmodified IO/restore span from `const replacing` to `const moved` hashes to
`8da694969d7fa31c37729398abc8c3010c78f8c2763b42d09d260361d0b51f0d`.
Final destination-await/signal ordering, exclusive temporary creation, rename
publication and post-rename ownership release remain intact; no hard-link
filesystem requirement is added. No #2071 layouts/text fitting, bridge/UI or
grammar change is included.

## Verification and concurrent work

The focused seam run passed **721 tests in 47 files** with one worker, covering
PPTX/Office/OOXML, all #384 protocol controls, dispatch cancellation/denial,
read-scope/taint, FIFO, runtime registration and historical/current catalog
parity. The final progress selection passed **63 tests in six files** after
the bounded-producer and raw-byte-budget delta. Four static gates and Windows classification are
recorded on the published head in the PR; no broad local global suite is run.
All six new test files are whole-file Windows critical entries beside their
HTTP/Office/PPTX area; all existing registrations are retained.

The predecessor recorded 14 native Windows failures in scoped-auth (one),
http-token-store (seven) and mcp-http-deferred (six), reproduced on its exact
base. They are not fixed, excluded or rebaselined here, and have not been
claimed green by this narrower selection. No quarantine or timeout changes.

Open-PR reconciliation at preparation: #391, #390, #389, #388, #387, #385,
#383, #382, #378, #368, #367 and #351 contain no duplicate #2070 port. Actual
intersections are triage/fork documentation, the Windows manifest, and HTTP/OS
README paragraphs. There is no overlap with this port's changed production
modules. Only relevant rows/series paragraphs are updated, and every other
registration is preserved. #351's CLI barrier is not copied. Main subsequently
advanced to `c08b595ff` through #381/#386; merge compatibility is checked before
publication, without importing unrelated changes into this slice.
