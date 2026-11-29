# W14.2 review corrections

Status: current
Owner: docs/reviews/

## 1. Incremental local writes

The real-store test `becomes and stays ready with 5000 real sessions and a foreign save every 50 ticks` failed before the fix: a save every 50 ticks kept the picker in its building state. Local notifications now carry the changed ID. Only that entry is reclassified immediately and its text/FTS matches refreshed; other texts and query hits remain cached. An unrelated write neither clears answers nor changes a ready build back to searching. The test also verifies immediate exclusion after an incognito transition, and a newly matching FTS row outside the prepared-text cap. Unknown-ID/close and external-connection changes still discard the whole cache. All 150 rail/store tests pass after the correction.

## 2. Empty-query presentation

Both `shows loading rather than an empty-history message before the first eligible empty-query list` (component) and `keeps the known eligible empty-query list available while a replacement list builds` (controller) failed before this fix. The empty query now returns the known admitted list during a replacement build, or the already admitted portion of a cold list. When no admitted list exists yet, the component shows loading instead of claiming no sessions exist. Store invalidation removes newly private rows from this fallback too.

## 3. Time-bounded build ticks

The fake-clock test `bounds every build tick to 16 ms plus one session using a fake clock` failed on fixed-size batches. Eligibility, FTS synchronization and text preparation now stop between sessions when their 16 ms tick budget is consumed. FTS sync is invoked for one session at a time, retaining the total 500-session backfill budget rather than stopping after a fixed number of ticks. The clock test charges real per-session costs to all three phases and bounds every scheduled task by the budget plus one session.

## 5. FTS cleanup failure during save

`persists a session even when FTS cleanup fails and rebuilds its index later` failed before the fix using a real SQLite trigger that rejects FTS deletion. A failed search cleanup no longer rolls back the chat write. Removing its search-state row leaves a durable retry marker and prevents stale hits; the next successful sync rebuilds that session. If even the marker cannot be written, in-memory search is kept unavailable until sync can reset it. The test verifies the saved transcript, no stale match, and recovery after the injected failure is removed.

## 4. Metadata documentation

The session README distinguishes actual production markers (`incognito`, Fusion worker IDs/metadata) and existing internal/subagent classification from the defensive private/hidden/withheld inputs, which have no production writer. This is documentation only and introduces no visibility setting.

## External/local version boundary

Also in point 1, `does not acknowledge an external privacy change as part of an unrelated local save` failed before the correction: a local notification could accidentally acknowledge an intervening external change. Local writes now send their before/after versions from inside the write transaction. An unmatched before-version forces the full invalidation, preserving privacy across both connections. The final consolidated tree is identical to the tree used for final verification.

## Final verification against main

Merged `origin/main` at `31b37ca77` before publication. Lint, imports, test typecheck and docs checks pass. The exact required suite reports 8,297 passed, 6 failed and 15 skipped. Five failure names reproduce on main (three Windows symlink cases, Ink render options, and the egress worker-temp rule). The remaining project-decisions concurrent-write failure passes in isolated file reruns on both branch and main (10 tests each). The complete suite is not green; no skips or exclusions were added. Details are in [w142-review-verification.json](w142-review-verification.json).

The real-store 5,000-session measurement reaches ready after 297 cold ticks (~1.22 s). A foreign save keeps it ready immediately, refreshes in one tick (~1.34 ms), and rereads zero transcripts. Saving every 50 ticks reaches ready after 317 ticks (~1.44 s), with 400 transcript reads total. Timing is host-dependent: a synchronous session operation, initial FTS setup or GC can overrun the cooperative budget (observed worst cold tick ~114 ms; continuous-write tick ~39 ms). The fake-clock regression bounds work to 16 ms plus one session; it does not claim a hard real-time latency guarantee.

| Review point | Commit | Red-first evidence |
| --- | --- | --- |
| 1. Incremental writes/privacy | `e53fa16a6` | 5,000-session build starved; targeted FTS update stayed stale; external/local privacy version leaked |
| 2. Empty query | `47796c579` | Component claimed empty history; replacement list lost known rows |
| 3. Tick budget | `b1cc7007f` | Fake-clock tick exceeded budget plus one session |
| 4. Metadata docs | `160d078ed` | Documentation only; no production writer for defensive flags |
| 5. FTS save resilience | `060911507` | Injected FTS deletion error rolled back the canonical session save |
