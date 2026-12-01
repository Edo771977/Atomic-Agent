# W16.1: bounded current-conversation history

Status: current
Owner: docs/reviews/

This ports only upstream [#1771](https://github.com/AtomicBot-ai/atomic-agent/pull/1771),
reserved in [#233](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7304979424).
The starting fork main is `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`;
upstream main inspected is `16063dff069853c07dfeede7789407df908f5d0b`.
No existing `-x` trailer or open W16.1 / conversation.history PR was found before reservation.
W10.2 and #281 are present. This does not import regeneration archives #1570/#282,
W16.2, files.search, or an archive export route. Those deferrals remain.

## Provenance and observed failures

All five source commits were imported separately with `cherry-pick -x`.
For each merge below, its `M^1..M^2` edge range was enumerated: the union is
exactly these five S, in order (the first merge contains two S).

| Upstream S | Merge M / verified first-parent range | Fork commit | Failure observed before the relevant code |
| --- | --- | --- | --- |
| `8c3ba5d8fa6bcf5a33c9d0f4e1245f998766da87` | `6e87af1cec1490c43b7fa50d9df5c05b863ac780`: `0d5654b5853d8e481b18cdc9c6942fe0fc295b28..48c9897bf4e58534a722cf3c976014854ce1519f` | `719be08a36f80396e26ddce3ec1cad4903b70543` | Three `conversation-history-contract.test.ts` controls fail on base (missing builder/descriptor, pure-read classification, compaction hint). Before hardening, nine security controls fail: UTF-8 output in both model modes, oversized query and details, complete args serialization, scan limit, cancellation before/during search, visibility/identity, untrusted framing. An additional million-character query control fails because trim precedes the budget check. |
| `48c9897bf4e58534a722cf3c976014854ce1519f` | same first merge/range | `2c0501634` | `tool-contract-conformance.test.ts`: descriptor inventory is 124, expected 123 (one failure, seven passes). Fork's five project tools remain. |
| `871a00ee157d7ad037344fb6a6b43b964c24dd88` | `a48e0739205b9c086835b314b35d9828c6b155fb`: `7a5e1e0deae6c511b4624c4555702049dbd5d12a..871a00ee157d7ad037344fb6a6b43b964c24dd88` | `8301922d8` | Added production-grammar contract fails because tool-name lacks conversation-tool. Root remains tool-call-array. |
| `36949a4fa01851c41720801a1c144e22dfc09c9d` | `5d46ffc0392a0a44abd03a5372d0c03ace722fd0`: `2ebcb701ceb306824fd137d0173dcafa0b611bdb..36949a4fa01851c41720801a1c144e22dfc09c9d` | `ed2055f0c` | Upstream MCP order test fails: mcp-native-tool restored ahead of conversation/research groups (one failure, eleven passes). |
| `9e283025f6f718dba74b5b7faddbe98abde5277f` | `4c9bdd41511e99368efa95e91121cc7fd1862fb8`: `e087303a2476d84f15c1179294067fa06715218a..9e283025f6f718dba74b5b7faddbe98abde5277f` | `7f4384ea4` | No-anchor MCP test restores the native group before reply instead of at end; two failures, eleven passes including the existing matching control. |

The first S's catalog/grammar conflict adaptation retains the fork's project
registrations, resource taxonomy, schemas, read confinement and optional cross-session policy.
It does not introduce upstream file-index context from the surrounding diff.
The compaction hint belongs to the changing conversation context, not the stable prefix.

## Admission and data boundaries

The production catalog injects SessionStore.load. Dispatch supplies the real
ToolContext.sessionId; dispatch rejects an unknown args.sessionId, and even direct
builder calls cannot use it to switch chats. The tool validates that ID,
checks live provider visibility before loading, and refuses a snapshot with a
different identity. It reads only records before a checkpoint accepted by the
shared hash and call/result-boundary validator. Protected live records and
invalid or split-pair checkpoints are not searched or rendered.

History is readonly, pure_read, and offered through the ordinary descriptor,
schema, role and dispatch paths. The actual ToolRegistry masks current secrets,
neutralizes control markers, frames the result as UNTRUSTED EXTERNAL CONTENT
and notes untrusted content on the current session. A past user instruction is
inside tool-result data: no new user message, approval, consent or role is created.
Same-session reads retain that session's existing scope/read taint; no cross-chat
read or policy broadening is introduced. HTTP admission retains token scopes and
private/unknown indistinguishability before runtime.runTurn. TurnController owns
the queue; the tool introduces no second lock and no direct executeTurn ingress.

The reader itself performs no writes. Incognito reads use the existing registry
no-spill path; this feature adds neither an archive nor an export. Existing
incognito session storage behavior is not a new retention guarantee.

## Bounded work and answers

| Surface | Enforced limit |
| --- | --- |
| Query | 512 UTF-16 code units and 1,024 UTF-8 bytes, checked before trim/load; no query echo, including no-match details |
| Read | At most 40 records, 4,000 characters/bytes per rendered row; 16,000 characters and UTF-8 bytes per window with reserved header/framing room |
| Search | First 2,000 compacted records, at most eight terms and 20 retained hits; 240-character snippets; scanLimited and a continuation note disclose incomplete scans |
| Details | Fixed field/reason errors or bounded numeric indices, counts, scores and boolean scan status; never raw query or transcript |
| Tool args | Bounded projection before JSON.stringify: depth four, 64 nodes, eight keys/elements per container, finite strings; no complete raw argument serialization or input toJSON |
| Checkpoint validation | At most 20,000 loaded records; boundary record capped at 64 KB, 512 nodes, depth 16, 64 keys before the shared boundary hash |
| Cancellation | Abort before snapshot read and after it; event-loop yield/check every 32 search records and 16 read records |

Limits apply after the store has loaded its existing snapshot; they do not make
SessionStore's existing database deserialization incremental or add a new index.
Search covers bounded text per record, and says so in the no-match answer; a very
large record may need its original source. Oversized boundary validation fails
closed rather than claiming that an unchecked checkpoint is valid.

Tests exercise huge emoji records through real local/cloud registry paths,
complete details, enormous query/args/boundary records, no-match query,
cancellation, scan reads, bad hashes and split pairs, identity/visibility,
secret masking, incognito no-spill, and actual HTTP queue/auth dispatch.

## Regression fixture reconciliation

The full focused run exposed three fixture expectations as well as the earlier
catalog fake-store type error. The static grammar is now 16,515 characters with
LF (16,709 with this Windows checkout's CRLF), above the old 16 KiB test guard;
the main grammar with LF passed that control before this port. Its artifact-size
guard is 17 KiB; the independent 512-byte / 8-KiB reasoning-growth guards remain.
No runtime dispatch, input or reasoning limit is raised. The surgical rewrite
assertion now checks the original line ending on each replaced line too.

The W10.1 pre-import snapshot now uses the complete immutable shared catalog
from `src/llm/grammar/fixtures/pre-w16-w18-tool-descriptors.ts`, export
`PRE_W16_W18_TOOL_DESCRIPTORS` (123 descriptors, hash
`dc21fb73ca7de7f6ac0a0b4d6898e680011215f79a723941e2af00b55e44da82`).
The fixture is byte-identical to #364's `a3296f1d0` plus `e7392be23`, imported
with `-x` as `2828d2a2b` and `f65c6691c`. The historical first block and fixture
pinning test are shared verbatim; the golden is unchanged. No live catalog
filter or arbitrary hash refresh remains. The current-catalog control still
asserts history is offered, the hint stays outside the prefix, and compaction
and rereading preserve prefix bytes within the session/catalog scope.

Test typecheck initially reported the verification fixture's missing load method
and a changed diagnostic rendering for an existing slot-affinity fixture. The
fake store now implements load. The slot fixture explicitly supplies grammar
transport and a null call adapter; its two existing diagnostics are removed with
`typecheck:tests:reduce`, without adding allowances. The ledger delta retains
only that reduction, omitting unrelated inventory/line-number refreshes.

## Initial validation (7ee26e390)

`npm run lint`, `npm run imports:check`, `npm run typecheck:tests` and
`npm run docs:check` pass as the publication gates. The final type check retains
663 explicit pre-existing debt diagnostics and adds no allowances.

The focused selection covers `src/tools/memory`, session compaction, runtime
catalog/composition, cross-session policy, FIFO, global tool conformance,
roles, Fusion checkpoints, stable prefix/sections, descriptors, MCP grammar,
production grammar/text contract, cloud-context seam and Windows manifest.
The final results combine that selection with the corrected grammar/prefix
fixtures, six real HTTP controls and the one selected slot-affinity control:
367 passing controls in 33 files. The other 164 slot-file tests were not selected;
the full repository suite and live/provider evals were not run.

`docs:check` was run with the twelve immutable archive files restored from their
Git blobs for checksum verification, then their Windows checkout was restored;
no archive change is committed. HTTP loopback tests require a process outside
the sandbox that refused localhost connections with EACCES. All test commands
use one worker, without parallel test suites.

The fixture follow-ups are `4f2deef95` (snapshot-load catalog fake) and
`de3589983` (slot metadata plus the two-diagnostic ledger reduction). New tool tests are
supplemental in the Windows manifest near the learning/memory entries; the HTTP
ownership/auth boundary test is critical near the HTTP session controls.
Independent Codex review and merge belong to the coordinating chat; this port
has not reviewed or merged itself.


## Independent-review corrections

The independent review of `7ee26e390c3b1bf251f78465956607f46cc75055`
found two P2 defects. Its frozen repro was copied for execution with only the
module import paths pointed at this worktree; the frozen artifact was not edited.

| Point | Observed RED before correction | Separate commit |
| --- | --- | --- |
| Credentials across cuts | Six failures in `conversation-history-redaction.test.ts`: record, search snippet and args cuts in local/cloud, with two complete-credential positive controls already passing | `1daa4c416` |
| Actual framed byte limit | After the first fix, two new controls still returned 27,885 bytes when marker neutralization expanded the body; local/cloud both failed the 16,000-byte invariant. The original 43,965-byte credential expansion is also retained as a control | `917b97eb6` |
| Current catalog in parity/cost | 47 functional failures and all 63 selected cost cases failed at expected length 123 / actual 124. Identifiers are now checked exactly against the immutable 123 plus conversation.history, with the current catalog registered on both executors | `7f6dd4724` |

The registry installs its current credential masker in ToolContext for tools
that truncate source text, overriding a caller-supplied context value. History
masks complete fields before record, argument or snippet cuts. A field exceeding
64,000 characters or UTF-8 bytes is omitted as a whole with a fixed notice;
no unexamined prefix is emitted. JSON projection remains finite, and the
registry's ordinary final masking and taint pipeline remain enabled.

History opts into `untrustedOutputBudget`. The existing framing path applies
that ceiling after final credential masking, control-marker neutralization,
nonce removal and forged-fence defusing. It truncates only the sanitized body,
reserving the exact opening/closing frame and note bytes. Summary and kept full
output each remain within 16,000 UTF-8 bytes and UTF-16 code units; truncation
flags survive cloud promotion. The closing nonce fence remains complete.
Other tools retain their existing framing bytes and budgets.

The shared historical catalog is used only to establish the exact expected
identifier set. Both sides of the parity and complete-step benchmark use the
real current descriptors and register all 124 tools. The history call is appended
to the functional corpus, preserving the existing retained-case indices. Explicit
one-call history controls cover grammar, skipped grammar and native tools. The
1.2 relative cost limit, all three sizes and all three transports are unchanged.

Store loading also performs its pre-existing checkpoint validation (including
hashing a complete boundary record) before this tool's post-load admission.
Neither the whole store load nor arbitrary object-key enumeration is claimed
to have constant work; the tool's budgets start after the snapshot is loaded.
#1570/#282 and W16.2 remain deferred. Final revision validation follows below.


### Final integration evidence

Updated main `ef4a70493` is integrated in `944bf83c9`; all Windows manifest
entries and other series' fork-differences/triage records are retained.
The shared vision catalog hunk from `3201f7d9c` arrived with main's #364.
It restores 17/19 historical cases here. The remaining two llama cases fail
with exactly 537 additional JSON wire bytes from the current grammar input
(new conversation group plus checkout line endings). `a4b137af2` supplies the
canonical grammar blob of recorded main `314fa3027` as the historical input,
verified by SHA-256 `e26fd8c4b5abe6f2bf945ccd5b72ab2dd459495db8554775731b8743f312c21e`.
No returned body is filtered and neither historical golden is changed.
All 19 historical cases and 24 separate live-catalog runtime cases pass,
including unary and streaming paths. Current root-array/history grammar and
compaction/reread/prefix controls remain separate.

A further stored-data control exposes that SessionStore normalization retains
array entries without checking each field's TypeScript union. Four RED cases
show two credential fragments in malformed status labels and two TypeErrors
for non-string text (local/cloud). `3d6332d07` admits only ok/error status labels
(otherwise unknown) and replaces non-string fields with a fixed notice; all
33 redaction/security controls then pass. The registry-owned masker override
and runtime budget metadata are also checked directly.

[The cost inventory](w161-cost-cases.json) contains exactly 63 unique keys:
three sizes × three transports × seven forms. Every measured ratio is at most
1.2; the observed maximum is 1.0921822047858407. The first run completed 56
cases, then Vitest reported a worker fork error / unexpected worker exit and
exited 1. Its combined stdout/stderr log is preserved with a checksum. The
cause is undetermined: neither OOM nor timeout nor external termination is
asserted. A fresh process completes only the seven remaining native-tools
1-MiB cases, with the same setup, reference hashes, input, timing/median policy
and threshold. It exits 0. Fresh heap/JIT state and both log checksums are
recorded; none of the first 56 cases is rerun or counted twice. The interrupted
run is explicitly not a suite PASS. Original logs remain in the workspace's
w161-evidence directory.

Those local timings were collected at `7f6dd4724`, before the later main
integration changed common step/prompt code. They are not claimed as a full
cost-gate PASS for the final head. The unchanged unsharded CI gate remains
required and must run against the published integration. The current catalog
audit records all 124 identifiers: exactly the immutable 123 plus history;
no identifiers disappear. The only other descriptor changed from the baseline
is main's expected write_pptx summary/argsSchema/argsJsonSchema/compact change.
Both parity executors use the real current descriptors, without dropping
those additions or replacing schemas with the historical fixture.


### Rechecking normalized text before later cuts

Four additional RED controls show that collapsing snippet whitespace or
normalizing record CRLF can form a configured credential immediately before a
later cut. `2da09f2e3` rechecks those normalized forms and the constructed row/window
before cutting. A fifth control exposed nonsecret CRLF fidelity in JSON arguments;
normalization is now used for the extra secret check without changing those
argument bytes unless a newly exposed credential must be redacted. All 47
history/redaction/security controls pass; the final focused selection includes
these five controls. No input, reasoning, scope or dispatch ceiling is relaxed.

### R2 validation on the updated integration

- lint: pass.
- imports:check: 2,851 modules, 11,965 local edges, zero runtime cycles/exceptions.
- typecheck:tests: 5,734 roots, 134 test TSX, 663 existing debt diagnostics; no new errors or allowances.
- Focused Vitest: 585 pass in 40 files. The 64 skips are the 63 opt-in cost cases and one platform-only spill case.
- Vision: 19 historical plus 24 live-catalog/runtime controls pass in two files.
- Independent frozen repro: all eight pass after updating only its copied module paths.
- docs:check: 431 active files, 21 instruction files; links, metadata and archive coverage pass.
- Local cost evidence: 63 unique ratios pass in two processes at measured head 7f6dd4724, with interrupted-run status and later main integration explicitly distinguished in the inventory. This is not a full-suite or final-head CI PASS.

The full repository suite and live/paid provider evals were not run locally.
No automatic review, approval or merge is performed. The next published SHA is
frozen for the coordinator's independent R2 review; complete CI remains required.


### Source provenance of the two cost runs

The inventory now records the Git source commit/tree, dependency-lock checksum
and canonical SHA-256/Git-blob hashes of the known imported harness, reference,
candidate and common sources for both processes. Their source manifest identity
is the same: no runtime source, selected benchmark/reference file or dependency
install changed between the runs. Documentation and unselected test edits are
listed separately. The reference checks its own source hashes after CRLF-to-LF
normalization. A complete module-load trace, generated-JavaScript hashes and
per-module raw checkout-EOL hashes were not captured and are not invented.
The inert benchmark does not execute history record IO or its redactor.

Status validation, the later main/common-step integration and shared fixtures,
the pinned vision grammar and spaces/CRLF rechecks all follow the measurements;
their commit IDs and dates are recorded alongside changed final-source hashes.
Accordingly the 63 keys are diagnostic evidence per case, never a full-suite
PASS or a cost-gate PASS of the final integrated head. The full CI gate on the
newly frozen head remains necessary. The original combined logs and exit codes
are retained; the worker's root cause remains undetermined.


## Independent R2 findings and R3 corrections

The independent review of `11c1344e159e6bff0e7b946288637120b903682b`
found three further P2 cases. Each correction starts with a failing behavioral
test; the R1 repros, golden fixtures and 1.20 cost threshold remain unchanged.

| Finding | Correction | Observed RED before implementation |
| --- | --- | --- |
| A suspended owning turn reads a replacement incognito birth under the same ID | `845ebcad8` | The real HTTP/runtime/fake-provider regression returned `ok` instead of `unavailable`. Two unit cases also returned history after a birth change during read/search, and a missing admitted birth loaded the transcript. |
| Search cuts a field before whitespace normalization exposes the complete configured credential | `44fc21e4e` | Ten local/cloud cases leaked a credential prefix across user/reply/result text, argument values and JSON-key cuts. Tool-name controls and original-whitespace reread controls accompany them. |
| Pagination advances beyond records omitted by final framing or summary-tail selection | This commit, `fix(history): retain record pagination through final framing` | Five of six local/cloud controls failed: three marker-expansion cursor cases and two multiline-summary membership cases. |

The step passes the owning session's opaque birth through the existing batch
context; no argument can select it. A metadata-only check precedes transcript
load, the loaded snapshot must match, and visibility/birth are checked again
after the asynchronous read/search. A source exposing identity metadata fails
closed without an admitted birth. Existing FIFO, launch scope and cancellation
paths are unchanged. Legacy births keep the shared sessionBirthId semantics.

Search masks complete bounded fields both before and after whitespace
normalization, including JSON keys/values, before their first cut. Rereading
preserves original whitespace. For ranged reads, marker neutralization and
masking precede field cuts; every candidate page is measured with its actual
nonce frame against the unchanged 16,000-character/UTF-8-byte ceilings. Only
admitted complete record rows advance `details.to`. The bounded read page is
already its summary, so generic tail selection cannot remove earlier records.
Record/window truncation is explicit; subsequent pages include omitted records.
The registry still masks, frames, enforces its ceiling and applies taint.

All new regressors extend the existing HTTP critical and history supplemental
files already classified next to their areas in the Windows manifest. No new
test file, manifest exclusion or golden/threshold change is introduced.

The requested compatibility diagnosis against #351 `dd447e156` found a clean
synthetic merge of the two committed heads, without changing either branch.
Its withToolRuntimeBoundary decorator forwards the original ToolContext to the
tool; history stays an ordinary pure read in the operator runtime. This is a
merge/static diagnosis, not an execution of #351's native runner tests or an
import of that PR. The live PR later reports `08cce9be2`; a second synthetic merge is also clean.
Both checks concern committed heads before this final documentation/page delta;
#351 is kept outside this history port.

R3 validation on the corrected sources:

- lint: pass.
- imports:check: 2,851 modules / 11,968 edges, zero cycles or exceptions.
- typecheck:tests: 5,734 roots / 134 test TSX, 663 existing debt diagnostics, no new errors or allowances.
- Targeted Vitest, one worker: 545 pass in 17 files; 64 skips are the 63 opt-in cost cases and one platform-only spill case.
- All twelve frozen R1/R2 Node repros pass; only module paths in copied repro files change. Their original reports and RED logs remain untouched.
- docs:check: 431 active files / 21 instruction files; links, metadata and archive coverage pass. Immutable archive bytes are checked from Git, with the worktree restored afterward.
- Original RED/GREEN/check logs are retained in the workspace w161-evidence directory as r3-birth-*, r3-search-*, r3-cursor-*, r3-frozen-repros-green.log, r3-targeted-final.log and r3-{lint,imports,types,docs}.log.

The corrected local head is frozen for independent R3 review. The remote PR head
remains the R2 SHA until publication is coordinated.
The earlier 63 cost measurements remain diagnostic per-case evidence only;
no local full matrix is repeated. Complete CI on the final published SHA is
still required, together with the coordinator's independent R3 review.


## Independent R3 metadata finding and R4 correction

C2's independent R3 review of `8598f28fa` closes every R1/R2 finding and
identifies one remaining P2: bounded tool arguments lose a ninth property or
part of a string without setting the read page's truncation metadata. The
four frozen local/cloud repros were rerun before implementation and all failed
with `truncated=false` (Node exit 1). The source regression matrix adds short
positive controls and key/element/depth/node/field-byte limit cases; no excluded
field is exposed to make a test pass.

This commit (`fix(history): report bounded argument projection truncation`)
forwards the existing record callback through boundedArgs and its internal
resource limits. A bounded read page publishes the resulting boolean in
`truncated`, `details.truncated` and its ephemeral `fullOutputTruncated`.
Intentional safe representations of accessors/unsupported values and complete
secret redaction alone do not claim a budget cut; getters/toJSON are never
executed. Pagination, framing, projection limits and the registry stay intact.
No test file is added: the extended redaction file retains its existing Windows
supplemental classification.

Validation on the corrected sources:

- 104 targeted tests pass in six files, one worker; history budgets, secrets, cursor and Windows manifest remain covered.
- 16 frozen Node repros pass serially: the original 12 R1/R2 controls plus C2's four metadata cases. Frozen original reports/repros are untouched; copied module paths are the only adaptation.
- Lint and imports:check pass; 2,851 modules / 11,968 edges, zero cycles or exceptions.
- typecheck:tests passes: 5,734 roots / 134 test TSX, 663 existing debt diagnostics and no new errors. The ledger Git object is unchanged since R2; no allowance or debt entry is added. The new receipt explicitly records this count, independently of pass counts from earlier author/reviewer selections.

The intersection with main `b30429a071f6c829244807decbb6a21885539694`
was checked in a separate synthetic merge snapshot, overlaid with the exact two
corrected source/test files. The combined runtime-turn-service → step → batch
path retains both the Office publication capability and the owning session
birth. Five intersection files pass 44 tests with one worker, including real
HTTP/fake-provider history ownership, Office receipts/request isolation,
cancellation/revocation/replacement and the Windows manifest. This is targeted
integration evidence, not a full combined-tree suite or a branch merge.

Each manifest group is exactly the union of both inputs, without duplicates:
94 external critical, 131 critical and 127 supplemental files. Office's
publication implementation, HTTP frame adapter and
`docs/reviews/w181a-office-file-frames.md` are byte-identical to main in that
snapshot. The Office receipt and either branch remain unmodified; no #351
content is imported. The new local head is frozen for narrow independent review
before push. The 63 old cost measurements remain diagnostic; complete CI on the
final published SHA is mandatory.
