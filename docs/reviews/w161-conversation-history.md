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

The W10.1 pre-import snapshot still uses its original catalog, excluding only
the newly introduced descriptor; its history, TUI projection and prefix hash
remain unchanged. A separate control uses the actual current catalog, asserts
history is offered there, and checks prefix byte equality before compaction,
after compaction and after a history result. The hint is outside that prefix.
Upgrading the catalog introduces one static descriptor; the claim is stability
within the session/catalog scope, not equal prefixes between binary versions.

Test typecheck initially reported the verification fixture's missing load method
and a changed diagnostic rendering for an existing slot-affinity fixture. The
fake store now implements load. The slot fixture explicitly supplies grammar
transport and a null call adapter; its two existing diagnostics are removed with
`typecheck:tests:reduce`, without adding allowances. The ledger delta retains
only that reduction, omitting unrelated inventory/line-number refreshes.

## Validation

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
