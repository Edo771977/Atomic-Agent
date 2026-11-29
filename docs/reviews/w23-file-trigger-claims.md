# W2.3: atomic file-trigger tasks

Status: current
Owner: docs/reviews/

Base: `624a424f9` from origin/main, fetched 29 November 2026. Upstream #1928 imported with one `cherry-pick -x` for each source: `ab33407346fca8a40597a00d22af2f044c4d1d11`, `3b5f8ccfeb7a0f633a920b6ab97b53c36288ee34`.


**Initial import snapshot.** The behavior and validation below describe the first import, before review corrections. For the current contracts, commits and final results, see the [W2.3 review follow-up](w23-review-followup.md).

## Fork adaptations

The scheduler conflict preserves the fork's existing sidecar AbortController, interval-only settling and owner/Telegram leadership rules. It adds upstream's immediate leadership confirmation. The README conflict keeps the fork's explicit limits on cooperative mail-sidecar cancellation; this port does not claim mail fencing.

Upstream's separate filesystem claims expire after a day and fail open on I/O errors. They can consume an event before task insertion. The fork replaces them with a content-free SHA-256 receipt in tasks.sqlite and task creation inside one immediate transaction. Receipts have no time expiry and survive task deletion. The runner starts eager execution only after commit and never schedules a second drain for a duplicate. No prompt, file path or log line is stored in a receipt.

This deduplicates delivered events. Watchers still ignore pre-existing files at startup, so this is not an offline event replay service.

## Test-first evidence

Before the import, the four confirmLeadership assertions fail because that method is absent; the new claims/handover suites cannot load the absent upstream module. Three durable persistence tests fail because the atomic API/schema is absent. The real-process crash tests also fail before adaptation. Existing per-term cancellation assertions already pass on main and remain in place.

Final tests exercise two independent database connections during overlapping watchers, leader handover before the old tick, rollback on validation or receipt-write error, no expiry after seven days, and real child processes exiting both before and after task insertion. Restart retries the rolled-back event exactly once. The runtime seam verifies stored read taint and the W2.1 FIFO while an existing owner holds the session lock. Existing real leadership tests cover Telegram priority and sidecar cancellation.

New tests are whole-file critical entries in the native Windows gate. No reserved implementation area is modified.

## Validation

`npm ci`, lint, imports, test types and docs all pass on Windows / Node 26.13.1. The test-type ledger retains its 666 existing diagnostics, with no new errors or allowances. Imports have zero runtime cycles or exceptions. Windows checkout line conversions were restored to repository bytes for the archive checksum checks; no archived content is changed by this PR.

The requested full Windows command passes **1,842 tests**, with **4 existing failures and 1 existing skip**, across 170 files. Three failures require symlinks unavailable to the Windows test token; the fourth is the existing write-out rule assertion in runtime-egress-guard. Every name reproduces on a clean main checkout with the same permissions. No file is excluded or quarantined.

The same complete requested selection passes on Linux / Node 26.13.1: **1,846 passed, 0 failed, 1 existing skip**, across 170 files. Both selections include `scripts/run-windows-core-tests.test.ts`.

[Machine-readable verification](w23-verification.json) records the red stages, the full Windows result, clean-main comparisons and Linux result. The final runtime isolation test passes, including stored read taint and the held W2.1 lock.
