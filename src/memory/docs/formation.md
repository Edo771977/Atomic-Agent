# Memory formation and lifecycle

Status: current
Owner: src/memory/

## Write path

Reflection forms bounded profile facts and notes from completed turn observations. Typed notes, segmented reflection and any-speaker extraction are optional and disabled by default. Query rewriting has a different default: it is enabled. Do not describe all v2.5 features as opt-in.

Reflection skips probe-only and one-off instruction turns and rejects ungrounded user names, assistant identity and instruction-as-preference writes. [Grounding](../reflection/reflection-grounding.ts) checks actual user messages. At boot, [name verification](../name-grounding.ts) walks stored user messages without blocking startup; `ProfileStore.listForPrompt()` omits unchecked or ungrounded name-like facts while retaining their history.

ProfileStore retains temporal history until `remove` (`memory.profile.remove`) or `maxEntries` eviction forgets a key, which deletes every version so `memory.profile.history` returns nothing for it; note content is not rewritten by tag evolution. Link generation, neighbor evolution and vote curation operate through their stores and bounded runners. After a link-generation timeout the session skips the next few link calls (doubling on repeat timeouts, reset by a call that completes) instead of retrying on the next turn. With the default `requireSharedTag=true`, consolidation first keeps the most frequent (topic tag, workingDir) pair in each link component and reapplies the size floor, then groups unclaimed notes by the same pair (rarest pair first, at most 12 members in each tag-pass group, excluding reflection/superseded). Neither pass joins projects: workingDir uses exact stored string equality and global notes (`null`) form a separate group. Constraint scopes are partitioned before either pass. With `requireSharedTag=false`, consolidation remains link-only: each connected component is partitioned by exact stored workingDir, global notes stay separate, and each group must independently reach the size floor. Its timer has explicit shutdown ownership. Each tick reads at most 200 eligible notes per exact constraint-scope pass. Each scope has its own durable keyset cursor in `schema_meta`, so older notes are reached over ticks independently. Clusters form only within a page; related notes that always land on different pages are not grouped together (a known limit). When the model abstains from a cluster, its unchanged notes sit out for one interval after completion, doubling on each repeat abstain up to 7 days (persisted on the note rows). Content/tag edits and dedup merges clear the wait; plain recall does not. A note edited while the call was in flight is not deferred for the old snapshot; timeouts and failures retry on the next tick. Every tick writes one `consolidator.tick` summary log line, the no-op tick included.

Each cluster receives a fresh lease when its call begins. The lease is the distill timeout plus 15 seconds, with a minimum of 60 seconds. Neighbor evolution and note reconciliation honor the larger of that window and memory.evolution.leaseMs, so their writes cannot expire the lease mid-distillation.

Sub-runners must isolate errors, cancellation, provider/session identity and slots from the main turn. Credentials and other secrets must not become durable facts. Preserve dedup, utility eviction, capacity caps and leases; config controls the actual limits.

Repeated failures/timeouts are observed per session and sub-call kind by the memory health tracker. Runtime emits the operator warning once for the affected streak; these fire-and-forget calls do not turn the main agent step into an infrastructure failure. Keep the session attribution when wiring a runner or forwarding its warning.

With `memory.notes.reconcile` on (off by default), [note reconciliation](../reconcile/index.ts) runs after reflection: one bounded background call compares the first new note with a few similar older notes (sharing at least two topic words, common function words ignored) of the same working directory (global notes with global notes; never a `source: "user"` note) and tags the ones it replaces (or the new note, when it only repeats one) `superseded` plus `superseded-by-<id>`; the context provider then leaves notes carrying that pair out of recall and the index (a lone `superseded` tag from an older version hides nothing). Searches through `memory.notes.recall` and the memory view's search skip them too; a fetch by id and the memory view's list still show them. `atomic-agent memory unsupersede <id>` (`MemoryStore.clearSuperseded`) removes the mark when the reconciler got it wrong. No candidates means no call; a timeout gives up, and the session then skips the next few calls (3, doubling to 24, like link generation). Its outcomes go to the memory health tracker as `note_reconcile`. `superseded` and `superseded-by-<id>` are reserved: `store()` (notes tool, reflection, imports, dedup) and `evolveTags()` (EVOLVE) drop them; only `MemoryStore.markSuperseded`, the reconciler's method, writes them. The consolidator never distills a superseded note into a lesson. Dedup never merges a write into an archived or superseded note, so a re-learned fact or a user's note stays visible.

Writes under a per-folder provider constraint carry it in `constraint_scope`; the consolidator and the embedding backfill run one pass per scope under that row's policy ([memory scoping](../../llm/docs/provider-policy.md#memory-scoping), [background jobs](../../llm/docs/provider-policy.md#background-jobs)).

Both clustering passes compare topic and lifecycle tags with ASCII case folded to lowercase; stored tags and Unicode lookalikes remain unchanged. See the [module guide](../README.md#ownership-and-dependencies) for the external-content provenance limitation.

With `requireSharedTag=true`, the link pass chooses the most frequent pair within each component, while the tag pass visits the rarest pairs first. Equal-size groups in both passes break ties by canonical tag first, then by exact `workingDir`: global notes (`null`) precede projects, and project directories use ascending string order. Since [#344](https://github.com/Edo771977/Atomic-Agent/pull/344), a single linked chain of three global `deploy` notes and three `/proj/a` `deploy` notes with `requireSharedTag=true` and `maxClustersPerTick=1` forms the global lesson first; before #344, `/proj/a` won. This makes the link-pass tie order consistent with the tag pass.

## Sources

- [Reflection](../reflection/reflection-runner.ts), [profile history](../profile-store.ts), [evolution](../evolution/index.ts), [links](../links/index.ts).
- [Consolidator](../consolidator/index.ts), [lessons](../lessons/index.ts), [procedures](../procedures/index.ts), [voting](../voting/index.ts).
- [Current defaults](../../config/docs/compatibility.md), [runtime lifecycle](../../runtime/docs/lifecycle.md).

## Historical rationale

The archived memory-fabric ledgers explain rollout decisions, not current defaults. Read them only for that history: [v2](../../../docs/archive/2026-10-06/MEMORY_FABRIC_V2.md), [v2.5](../../../docs/archive/2026-10-06/MEMORY_FABRIC_V2.5.md).
