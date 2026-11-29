# W14.2 third review

Status: current
Owner: docs/reviews/

## 1. Build-owned visible rows

The real-store construction regression uses 300 sessions and changes an admitted row after the first tick. The production admission predicate includes the existing archive filter. Deletion, archive, incognito and internal transitions previously left only the rows checked in that first tick. The tick now always writes the build-owned visible array, including after notification filters replace it. The existing store search classification is preserved; picker admission continues to exclude operator-archived chats separately. All four transitions leave exactly the other 299 IDs in empty and nonempty-query results, with no private row visible before flushing. These and the store privacy selection pass 15 tests.

## 2. Unique IDs during construction

`keeps IDs unique when an admitted unchecked session is saved during construction` failed with 301 rows for a 300-row list: refresh and the later eligibility tick both admitted s250. The build now owns an ID set shared by both admission paths and clears it together with its rows. Privacy removal also removes the ID so a legitimate later admission remains possible. All five real-store mutation cases pass.

## 3. Progress under external writes

Both real-store `finishes 400/5000 rows under continuous external writes while rechecking privacy` cases failed before the correction. A revision change still discards answers and requires a fresh admission pass for every entry. It retains a bounded text snapshot, inaccessible to queries until admission and the live per-session updatedAt stamp are checked. Partial builds retain already prepared texts across successive revisions; cached reuse does not consume one of the eight transcript-read slots. Eligibility uses the time budget without a fixed 25-row ceiling, avoiding perpetual restart of a 5,000-row admission pass. The tests write from a second connection every 50 ticks, exclude a newly incognito row immediately, bound reads to unique prepared IDs, and then verify that changing one transcript with the original entry list rereads exactly that transcript. The full rail selection passes 135 tests.

## 5. Double FTS failure

`rebuilds global FTS after a double cleanup failure instead of refreshing only one session` failed before the change: a lines-delete error plus a state-marker-delete error left the controller ready and scheduled only the written ID. A pending global reset now sends an unknown-ID notification, discarding the whole picker build; after recovery its normal global sync restores FTS matches for sessions outside the loaded list too. The double-failure and canonical-save recovery tests pass. Normal bounded FTS backfill remains in effect.

## 6. Payload-write notifications

Both `notifies the changed ID and version pair for checkpoint/insertMissing payload writes` cases failed before the change. Successful checkpoint and insert-only writes now invalidate that session's derived search data and send its ID with the transaction's before/after versions. Failed checkpoints and ignored inserts do not notify. The notification tests and existing turn/turn-archive contracts pass 45 tests (one existing platform skip).

## 4. Fixed synchronization costs (optional, unchanged)

The cooperative budget still cannot interrupt a single synchronous SQLite operation. Orphan cleanup, stale counting and WAL work inside sync(1) remain possible overruns. Moving those costs once per build needs an explicit maintenance-round contract shared with non-picker search and external writers; it is not a trivial isolated change, so this optional optimization is left open. No hard 16 ms wall-clock guarantee is claimed.

## Regression commits

| Point | Commit | Red-first evidence |
| --- | --- | --- |
| 1. Complete admission during a build | `bbb077027` | Four 300-session transitions: delete, archive, incognito, internal |
| 2. Unique IDs | `5a230d7f4` | Saving unchecked s250 yielded 301 rows for 300 IDs |
| 3. External progress and live stamps | `df9e5eeab` | Both 400/5,000-session builds starved under writes every 50 ticks |
| 4. Fixed sync costs | Unchanged, optional | Existing fake-clock budget does not cover SQLite maintenance costs |
| 5. Global recovery | `0568587d3` | Double FTS failure left the picker ready and omitted outside-list hits |
| 6. Payload-write notifications | `677b11d4f` | Checkpoint and insertMissing sent no changed-ID/version notification |

The initial targeted selection of these regressions plus the existing fake-clock budget passed all 11 tests, with no skips. The complete rail selection including the additional FTS-budget regression now passes all 137 tests. Consolidating the fixture fixes preserved the tested tree exactly before merging the latest main.

## FTS backfill progress across revisions (point 3)

The first full run after the launch merge found a genuine remaining starvation: the 5,000-session external-write case stayed building after 1,500 ticks under load. A deterministic slow-clock test then reproduced the cause: every revision reset the 500-session FTS backfill counter, preventing text preparation while many rows remained stale. That counter now belongs to the same loaded list across revision restarts; a new revision still gets a follow-up sync, and admission is fully rechecked. New lists and unknown-ID/full invalidations reset the budget. This correction is consolidated into the same point-3 commit. The new slow-clock test failed before the change and passes together with the full 137-test rail selection.

## Final verification

The final code includes main `3afbbc85b` (launch/#321). Lint, imports, test typecheck (666 existing diagnostics, zero new) and docs checks pass. The entire required session/TUI/runtime plus Windows-gate selection completes with **8,325 passed, 6 failed and 15 skipped**. Five failure names reproduce on the same main: three Windows symlink cases, Ink render options and the egress worker-temp rule. The additional project-decisions concurrent-write case passes unchanged in isolated reruns on branch and main (10 tests each). The full suite remains non-green; no test exclusions, timeout changes or skip annotations were added. All new regressions pass, including the real-store 5,000-session test that failed in the earlier full attempt. [Results and red/green evidence](w142-third-verification.json).
