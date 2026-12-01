# W11.2b: consolidator backoff, paging and leases

Status: current
Owner: src/memory/

This ports upstream #1934 after W11.1/W11.2 and the fork's #344/#346/#349 follow-ups. The initial base is `7e5f3d256`. No model service is needed for the tests: completions, clocks, notes and policies are synthetic.

## Source provenance and fail-before

The upstream merge `eac20ed2a843aafdd608aadb3af1b4e599c86026` has exactly three source commits in `M^1..M^2`, all cherry-picked with `-x`:

| Source | Fork commit | Failing behavior before the port |
| --- | --- | --- |
| `2c45ddd208fdbe611ef59d24aa749814d8b8247a` | `504244ae7` | Five tests fail on the base: an abstained cluster takes the next budget, waits do not double, old notes remain behind the first 200, empty ticks have no summary and backoff columns are absent. Transient failure retry already passes. |
| `741e2796f8efe31bd9e5a8faf72e30acbe74131e` | `3f726012c` | Three tests fail on `504244ae7`: content/tag edits retain backoff and the runtime passes 60,000 ms rather than 135,000 ms for a 120-second distill. |
| `1468944c0681ce941e10500811b3ecdd794da36a` | `c2e4d965a` | Two runtime tests fail on `3f726012c`: EVOLVE adds a tag and reconciliation supersedes a note 70 seconds into a 120-second distill. |

The independent Codex review found two additional races. Three regressions fail on `c2e4d965a`: the second cluster's lease starts at the tick's old time, an in-flight edit receives backoff for its old text, and a slow abstain starts its wait before completion. Commit `c2775560c` fixes these and adds controls for exact-scope cursors/writes, dedup reset and legacy migration.

## Fork adaptations

- Existing constraint-scope passes remain exact. Each scope has its own durable keyset cursor; state writes require `memory_scope_same`, and reads retain scope visibility. SQL filters archived, disabled, superseded and deferred notes before the page limit.
- Clustering still separates exact stored workingDir strings and global notes, with the established tag ordering and ASCII identity. A page is limited to 200 notes per scope. Related notes permanently split across pages are a known grouping limit.
- An abstain's wait starts when its call completes. Content, tags and timestamp are checked in the same transaction before deferring a note, including same-millisecond edits. Ordinary recall does not clear a wait; actual content/tag edits and dedup do.
- Each cluster receives a fresh acquisition timestamp and a lease covering its distill timeout plus 15 seconds, with a 60-second minimum. Evolution and reconciliation honor the larger of that window and their configured lease.
- Disabled notes still prevent runtime consolidator construction, incognito finalization creates no candidates, and every distill call owns a fresh Privacy Shield vault. Existing provider-policy refusal handling and lesson/procedure scope are preserved.
- The upstream conflict brought back `unarchive` and `setTags` from the deferred undo surface. Those methods are excluded; the fork's B7a1 restore decision remains unchanged.

## Verification commands

- `npx vitest run src/memory/consolidator/w112b-import-regression.test.ts`
- `npx vitest run src/runtime/composition/runtime-memory-services.test.ts`
- `npx vitest run src/memory src/config src/runtime/composition scripts/run-windows-core-tests.test.ts`
- `npm run lint`, `npm run imports:check`, `npm run typecheck:tests`, `npm run docs:check`

The new source tests and runtime lease seam are whole-file critical entries in the native Windows gate. Independent review additionally exercises two sequential long calls, same-tick edits, three exact scopes, migration/reopen and overlapping vaults. Gate results and the reviewed merge head are recorded in the PR and issue #233.
