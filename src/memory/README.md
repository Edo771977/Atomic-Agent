# Durable cross-session memory

Status: current
Owner: src/memory/

This area owns durable cross-session memory. Read [AGENTS.md](AGENTS.md) before changing it.

## Entry points

- [memory-store.ts](memory-store.ts)
- [profile-store.ts](profile-store.ts)
- [memory-context-provider.ts](memory-context-provider.ts)
- [reflection-runner.ts](reflection/reflection-runner.ts)

## Ownership and dependencies

MemoryStore and specialized profile/link/lesson/procedure/vote stores own persistence. The context provider retrieves bounded prompt material; reflection and its runners form or curate durable data; consolidator owns scheduled distillation. With the default `requireSharedTag=true`, both link and tag passes stay within the existing exact constraint-scope passes and one exact working directory. The link pass keeps the most frequent (topic tag, workingDir) pair in each component; unclaimed notes then form bounded tag/workingDir groups. Global notes (`workingDir=null`) remain separate from every project. With `requireSharedTag=false`, link-only mode partitions each connected component by exact stored workingDir, with global notes in a separate group, and reapplies the minimum size to every group; constraint scopes remain separate. Disabling notes prevents consolidator construction. Incognito turns produce no candidates. Runtime supplies provider/slot posture and shutdown; prompt owns placement and budgets. Read retrieval and formation independently.

With `requireSharedTag=true`, the link pass chooses the most frequent pair within each component, while the tag pass visits the rarest pairs first. Equal-size groups in both passes break ties by canonical tag first, then by exact `workingDir`: global notes (`null`) precede projects, and project directories use ascending string order. Since [#344](https://github.com/Edo771977/Atomic-Agent/pull/344), a single linked chain of three global `deploy` notes and three `/proj/a` `deploy` notes with `requireSharedTag=true` and `maxClustersPerTick=1` forms the global lesson first; before #344, `/proj/a` won. This makes the link-pass tie order consistent with the tag pass.

Each model completion in these runners uses a fresh Privacy Shield archive. Each distilled cluster owns its archive even though all clusters retain the `consolidator` routing partition. Reflection, rewriting, links, votes and reconciliation likewise keep routing identity separate from the per-call archive; concurrent clusters or calls cannot restore another call's private placeholders.

Clustering compares tags after folding ASCII `A-Z` to `a-z` in both link and tag passes: `Deploy`, `deploy` and `DEPLOY` share the canonical topic `deploy`. The shared-tag hint passed to distillation uses this ASCII-lowercase canonical form even when every member spells it `Deploy`; it does not select the most frequent original spelling. Each episode shows at most six tags in the prompt, preserving their stored spelling. If the shared topic tag falls beyond the first six, it replaces the last preview tag so the shared topic stays visible. Each note counts once for that topic. Lifecycle tags such as `Reflection` and `SUPERSEDED` are excluded with the same comparison. Clustering does not rewrite stored note tags or perform additional whitespace trimming: `MemoryStore.validateTags` already trims leading/trailing whitespace at save time, validates the result and removes exact duplicates. No Unicode normalization, Unicode case folding, lookalike substitution or path normalization is applied by clustering.

External-content limitation: persisted notes (`MemoryEntry` and the `memories` schema) have no structured external-origin or outside-content-taint field. `source` distinguishes only `agent` from `user`; `sessionId` and free-form tags do not preserve whether that session had read external content when the note was written. Approval's outside-content taint is transient, cleared at the next turn, and is not supplied to the consolidator. Therefore the tag pass cannot reliably exclude externally derived notes: such notes can enter a distillation prompt and become lessons more often than with link-only clustering. Constraint scopes and per-call Privacy Shield archives do not establish provenance. Reliable exclusion requires persisting provenance at write time, including legacy-note handling; this import does not claim to implement it or infer trust from missing metadata.

No durable store holds a credential: profile, note, lesson and procedure writes go through [memory-secret-guard.ts](memory-secret-guard.ts) (the shared [credential detector](../error-reporting/secret-detector.ts), the agent's own `.env` values, and labelled phrases such as "password: X", "the wifi password is X" or "API key: <hex>" that only memory refuses) and are refused with the store's validation error, which never echoes the value. Profile keys that name a credential (`*_api_key`, `*_token`, `*_password`) are refused too (`*_pat` only after a service such as `github_pat`), and a key and value are also read together (`pin` = `4821`); `remove`/`history` still accept them so a legacy row can be cleaned up.

## Backup and entry state

C3a keeps upstream #1584 facts extraction deferred: no import-facts engine is exposed before person-mediated approval, runtime-secret filtering and enforced candidate bounds. Existing scoped stores and memory controls remain in force. [Candidate review](../../docs/reviews/c3a-user-facts.md).

C3b also defers the dependent job/save/undo service (#1642): a job must retain its constraint scope through a later approval request and respect memory-enabled settings before touching these stores. [Service audit](../../docs/reviews/c3b-import-jobs.md).

Housekeeping history from upstream #1708 remains deferred in B7a1. No lesson/procedure undo, eviction history or merge splitting is enabled. [Audit and reopening conditions](../../docs/reviews/b7a1-memory-history.md).

[Backup and restore](memory-backup.ts) provide the shared CLI and TUI operations. A backup stages a consistent SQLite snapshot privately, checks stored values for credentials, rebuilds full-text indexes, and publishes the completed database atomically into a new private directory. Restore validates the schema and merges notes and active facts in one write transaction, preserving constraint scopes and disabled state. The target maintains its own search index and rebuilds embeddings through the normal backfill. Project files under `.atomic/project/lessons/` are outside this store.

An optional `disabled_at` column on notes and profile facts keeps entries available for person-operated listings while filtering them out of prompt retrieval and consolidation. Toggling records a reversible change in [the journal](evolution/memory-change-log.ts). An active profile fact carries its state forward to the next version.

## Task-specific reading

Read docs/retrieval.md for recall and docs/formation.md for reflection/consolidation; ../prompt/AGENTS.md for rendering.

## Validation

`npx vitest run src/memory`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).
