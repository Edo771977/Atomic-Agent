# W17.1: shared rewind service and terminal choices

Status: current
Owner: src/runtime/

Candidate for independent Codex review; not merged or counted as completed coverage of #233. The isolated branch started from origin/main `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`, including W17/#324. No equivalent trailer, existing service or competing W17.1 PR was found before reservation in #233. W10/W12 remain with their owners; #1570/#282/W16.2 stay deferred.

## Complete source chain

| Upstream source S | Upstream merge M | Fork commit | Adaptation |
| --- | --- | --- | --- |
| ccd57f393eb94475edea0682484a866f598086de | 6d682c6c2e06a6130c24bef572a7ea16921bd68a | 87b8d1ed497d2bfd0f3bcfb786b8a5f9a499e4ac | Separate cherry-pick -x; TUI choices and shared service, retaining the fork's lock, fresh-state admission, preview revisions, partial/skip/copy-integrity and successful-save checks. |
| 048ad3ac3776fd16f992166fc3f7996c2828a5da | 037e5c66888deca96b5ac9cdf4950638d8b7cbd4 | 90fa01ec8 | Separate cherry-pick -x; typed mocks, with boolean save to match #341. |

Both merges were inspected: the final merge's second parent alone omits the initial implementation. The source commits are ordinary commits, imported individually. Follow-up `a101ae046` binds revision digests to session birth after an additional fail-before at the actual HTTP ingress.

## Fork boundaries

The shared service reloads the stored chat, compares birth identity and transcript, and acquires the ordinary TurnController used by public runTurn. It repeats file planning under that lock and rechecks status, visibility, birth and full transcript after file IO. HTTP retains its actual read/chat/admin scopes and named-private/unknown ordering; a live callback rechecks visibility and authorization on loaded snapshots. The local terminal has local-operator authority; it is not treated as an HTTP named token.

All/conversation/files use this service. Terminal choices retain planHash/transcriptRev from the preview; changed files or messages require confirmation again. Digests include session birth without returning birthId. An old preview cannot authorize an identical reimport after deletion. This intentionally invalidates old fingerprints, requiring a new preview; field shapes are unchanged.

File-only does not save/truncate chat state, release its Privacy Shield archive, clear progress or drop copies. Damaged copies and write failures preserve chat and copies by default, reporting partial restored/deleted/failed results. HTTP skip/acceptFailed retain the fork behavior. A refused save reports stale/partial and keeps recovery copies/progress, instead of claiming success. No previousReplies, version archive or deferred endpoint is reenabled.

## Fail-before evidence

- Before importing production, the two upstream new suites failed to collect because the shared service and choice helper were absent on the fork base.
- Against the unadapted first S, `session-rewind-contract.test.ts` ran 24 tests: **21 failed, 3 passed**. Failures covered the missing ordinary lock, missing authoritative reload/birth checks, both preview digests, skip, corrupt-copy partial results and rejected-save recovery. The fork-adapted service passed all 24.
- Before second S, `npm run typecheck:tests` reported three TS2322 diagnostics for generic service mocks (save, clearTurnProgress, cancel). Typed mocks from second S, adapted to boolean save, remove those errors. Fixture shape errors introduced by the richer fork result types were fixed in the first import.
- At `90fa01ec8`, the added old-birth-preview service test failed for all three scopes. The actual HTTP listener test independently performed preview A, deletion, identical transcript/checkpoint reimport B, then apply using A's fingerprints: **three failures, HTTP 200 instead of 409**. Binding birth into the digest makes all six cases refuse before restore.
- Existing HTTP rewind/IO/lock suites retain transient-read recovery, partial restore and damaged-copy behavior. Named-token authority checks now run all three scopes and all four named roles. TUI tests cover the choice, all three applications, confirmed-preview invalidation and deletion without resurrection.

## Validation

Final gate results are recorded below after the single-worker targeted run. Fixtures use only disposable state/workspaces and inert text files; no model, external service, archive migration or manual terminal QA is involved.

Validation on production commit `a101ae046d01ec710f1ade34bd2203f5eb449cfe`: `npm ci`, `npm run lint`, `npm run imports:check`, `npm run typecheck:tests` and `npm run docs:check` passed. Import boundaries: 2821 modules, 11860 local edges, no runtime cycles or exceptions. Test types retain 665 existing explicit debt diagnostics with no new errors.

The targeted command in [the verification record](w171-verification.json) ran **32 files, 637 passed, 0 failed, 1 skipped**, with `--maxWorkers=1`. The skip is the ELOOP symlink fixture requiring Windows Developer Mode or administrator privileges. The Windows manifest's own test passed. The full configured suite, Linux native run and manual terminal QA were not run and are not claimed as passing.

## Independent-review correction: terminal confirmation

On reviewed SHA `deb9245a7`, permanent callback/root-reducer tests reproduce the out-of-order A/B preview with different points in all three scopes: the UI retains B but A overwrites the orchestrator cache, and B confirms through empty options. All three tests fail before correction (file overwrite in all/files, chat cut in conversation). A fourth test fails because calling terminal apply without a preview restores a file.

The correction gives each request an identity scoped to the current session birth/selection. The reducer carries the displayed preview's request id and fingerprints into submit; the orchestrator requires an exact match, consumes it once and always passes both fingerprints to the shared runtime service. Reopening, a newer request, Escape/backdrop dismissal and session switch invalidate pending previews. Further coverage checks a canceled request of the same point and completion after dismissal/replay of a consumed proof. The service boundary is unchanged. W17 manifest entries are placed beside their respective runtime/TUI/HTTP modules, preserving all other registrations.

First-correction focused verification: 115 tests passed across the orchestrator callback/reducer, choice state, submit and Windows manifest suites.

## Independent-review correction: late errors

After the first correction, seven permanent callback/root-reducer tests fail in RED: a preview exception closes another chat's picker; apply refusal and exception appear in another chat or after returning to the original view; a canceled preview exception closes a newer same-chat choice; and a preview exception reaches a new birth using the same id. These extend the independent review's three reproductions without modifying its external checkout or processes.

Preview catch now checks the same request/selection/birth identity as success and refusal. Apply captures its originating selection and checks it after await on every branch (success, typed refusal and thrown exception), including A -> B -> A. Quit invalidates pending choices. The shared runtime admission, lock, restore and save boundary stays unchanged.

Review correction commits: `2dcb9b80c` (confirmed request proofs) and `5f9408258` (late errors isolated by originating view). Both use the noreply committer. On production commit `5f94082583b182acd319ca52e1926742201ac004`, lint, imports:check, typecheck:tests and docs:check passed. The final single-worker command, including keyboard/backdrop coverage, ran **34 files, 719 passed, 0 failed, 1 skipped**. The only skip remains the ELOOP fixture requiring Windows symlink privileges. Exact command and RED/GREEN mapping are in [the verification record](w171-verification.json). Runtime/HTTP/session code is unchanged by these two corrections. The new head awaits independent review; this is not a self-approval or completed import.
