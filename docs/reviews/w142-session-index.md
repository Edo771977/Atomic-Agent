# W14.2: session picker index

Status: current
Owner: docs/reviews/

Issue #233; base `eba996c77301eebe7c9592f6969fc4497566edc9`. Dedicated checkout from updated origin/main; this branch is independent of W5.2. Upstream `1df404a1afe726ae50d938291f9ced966782bc49` was imported with `git cherry-pick -x` as one commit.

## Tests before code and adaptations

Before importing production code, seven store tests exposed private/hidden/withheld indexing and stale visibility transitions at an unchanged timestamp. The eighth failure showed the existing synchronous matcher reading transcripts during a keystroke with 5,000 loaded sessions. Incognito/internal/subagent and deferred-archive controls already passed on main.

After importing upstream, the privacy controller tests were replayed against its unadapted implementation: ten failed because it cached private titles or reused the identical list/query after deletion, closure or visibility changes. The port filters before retaining a title, reading text, storing an FTS hit or returning a result. Store writes remove old FTS rows in the session transaction, including same-timestamp changes. Read-only matches recheck current classification. Local write/delete/close notifications immediately discard text and hit caches; `data_version` catches changes from another connection on the next read. Teardown releases the subscription. Sentinel tests cover all these transitions and an external connection.

A later responsiveness regression counted 800 lowercasing operations on long transcripts in two queries. Lowercasing is now prepared off the input path, and the matcher accepts this prepared projection. No query falls back to reading uncached transcripts. Eligibility checks also run in scheduled batches; a separate red test caught the empty-query path doing all 5,000 checks synchronously. FTS hits remain available for loaded sessions beyond the 400-session prepared-text cap, retaining the loaded row's pin and counts.

## Storage and limits

The new TUI text/query caches are memory-only, capped at 400 sessions of 200,000 characters and 100 queries. Eligibility and FTS synchronization use 25-session batches; transcript reads and normalization use eight sessions per tick. The upstream per-build FTS synchronization budget remains 500 changed sessions. The existing SQLite FTS index remains on disk, in the sessions database, and indexes only eligible current chat lines. Tests inspect its actual rows for private sentinels, both initially and after visibility changes. They also inject a legacy top-level `previousReplies` archive and verify its sentinel is never indexed. This does not import #1570 or reopen #281 export.

## Verification

The [verification record](w142-verification.json) records the requested checks and any baseline failures. No source in the user's excluded areas is changed. Shared triage edits are confined to #1848/W14.2 rows and this PR's own fork-differences paragraph.

A mid-query sentinel also failed before its guard: a store change inside the FTS callback invalidated the cache while a local title match was already being calculated. The controller now checks the build identity/revision again before returning that answer.

Final focused checks: **149 rail/store tests and 16 mount/mouse tests pass**, with zero failures or skips. The first complete run had 9,311 passed, 804 failed and 49 skipped with local listeners/links denied. Repeated with local-process permissions: **10,072 passed, 45 failed, 47 skipped**. Clean main: **10,049 passed, 29 failed, 47 skipped**. All 29 remaining names coincide. The extra 16 were the mouse test runtime stand-in lacking the new eager SessionStore subscription; its fixture is now updated and all 16 pass. The full-selection figures precede that fixture update and the final mid-query guard; affected tests were rerun, not a second final complete selection. npm ci and all four required static/documentation checks pass, with 666 existing type-debt diagnostics and no new errors.
