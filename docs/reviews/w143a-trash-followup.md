# W14.3a — Trash lists and terminal restore

Status: final main integration prepared for independent delta review; no port merge performed.
Owner: src/session/, src/tui/, src/http/

## Source and fork baseline

- Upstream [#1969](https://github.com/AtomicBot-ai/atomic-agent/pull/1969), S `51e9f5b31f622db1b3ad4890e247236fb4d43f88`.
- S parent / merge base: `e89b59033db3494c0ffa6a3bc1786ba17c4ba894`.
- M `f60e92d28359708fcdebc6c618d580166bbca75c`, first parent `a3b9bcf9f5b2ff84857c7452c75e816977fc05f8`, second parent S. `git log --reverse M^1..M^2` contains exactly S; `git show --remerge-diff --format= M` is empty.
- Initial fork baseline `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58` includes #335, #341 (`9a0265eb67a1d5d969521c4c67b2486588c3b7be`) and W14.2 follow-ups #343 (`0c6ff83617f3bcf34d5f77f3a923c4adaf61c850`). No exact S trailer was reachable before this port.
- S changes exactly 24 files. Commit `db18a448c5651e22fe1629818b3ac5804caaf655` carries its `cherry picked from commit` trailer and imports 21 missing files/changes with adaptations. Three CLI files are intentionally unchanged from baseline: existing fork behavior is stronger and is not imported a second time for provenance alone.
- W15.2a/#2001, previousReplies #1570/#282 and unrelated upstream feature context are outside this port. W35.2–4 own concurrent TUI changes; publication follows their main integration.

## Complete S → fork reconciliation (24/24)

Test labels identify files by basename, next to their modules.

| Source file | Disposition | Fork decision | Evidence |
| --- | --- | --- | --- |
| `src/cli/export-command.ts` | Equivalent retained | Fork paged latest-active selection from #341 already skips Trash, archived and private rows before load, without the upstream 20-row cap. | run-resume-session / handoff-to-command / export-command |
| `src/cli/handoff-command.ts` | Equivalent retained | Keep latestActiveChat and explicit-ID behavior from #341; do not replace the stronger paged selector. | handoff-to-command |
| `src/cli/handoff-to-command.test.ts` | Equivalent retained | Keep fork cases for invisible/archived/Trash rows and paging; upstream's subset adds no missing behavior. | handoff-to-command |
| `src/http/README.md` | Port + adaptation | Explain list flags and admin Trash mutation; keep network scope, private admission and live-turn contract. | route-session-trashed / route-session-trash-boundaries |
| `src/http/route-session-trashed.test.ts` | Port + adaptation | Source list-flag assertions retain existing admin/privacy/409 coverage. | route-session-trashed |
| `src/http/route-sessions.ts` | Port | Desktop list exposes trashed and trashedAt; ordinary terminal summaries remain filtered. | route-session-trashed |
| `src/session/README.md` | Port + adaptation | Describe explicit Trash list and filtered summary pages; retain W14.2 invalidation and fork birth/tombstone semantics. Exclude unrelated conversation.history context. | session-summary-trash / session-search-trash |
| `src/session/index.ts` | Port + adaptation | Export Trash summary/options types and cap only. | session-trash-list |
| `src/session/session-store.ts` | Port + adaptation | Add cached SQL list and snapshot restore; retain all save/delete/turn-owner, birthId, tombstone and incognito code. | session-trash-list-boundaries / session-trash-boundaries |
| `src/session/session-summary-page.ts` | Port + adaptation | Exclude Trash before LIMIT and before archived keepId exception; public visibility is also applied before projection. | session-summary-trash |
| `src/session/session-trash-list.test.ts` | Port | Real SQLite list ordering, fallbacks and bound checks. | session-trash-list |
| `src/session/session-trash-list.ts` | Port + adaptation | SQL summaries; public admission before projection/LIMIT, capped previews, optional folder/exact/prefix scope and internal birth/event snapshot. | session-trash-list-boundaries |
| `src/tui/README.md` | Port | Link module ownership guide. | docs:check |
| `src/tui/chat-orchestrator.ts` | Port + adaptation | Wire Trash commands; restore under the actual turn controller and issuing-chat lifetime, refresh rail; guard pinned/pending admissions. | rail-session-trash / session-trash-boundaries |
| `src/tui/commands/slash-command-handler.test.ts` | Port | Source dispatcher test covers bare/list/restore routing. | slash-command-handler |
| `src/tui/commands/slash-command-handler.ts` | Port + adaptation | Parse /sessions arguments and call explicit callback; preserve fork commands. Exclude unrelated upstream model-ring/research context. | sessions-trash-routing |
| `src/tui/menu/menu-registry.test.ts` | Port | Verify deleted/restore discoverability. | menu-registry |
| `src/tui/menu/menu-registry.ts` | Port | Expose Trash list and restore command entries. | menu-registry |
| `src/tui/session-trash/README.md` | Port + adaptation | Document scoped public summaries, snapshot restore and fork retention; no upstream desktop automatic-purge promise. | docs:check |
| `src/tui/session-trash/session-trash-command.test.ts` | Port + adaptation | Keep parser/formatter/restore behavior, use real turn controller for async adapter. | session-trash-command |
| `src/tui/session-trash/session-trash-command.ts` | Port + adaptation | List and resolve number/full ID/prefix; public scope and unique prefix are checked in SQL; queued restore revalidates selected birth/event/folder. | session-trash-boundaries |
| `src/tui/submit-handler.ts` | Port | Pass typed Trash callback from submit dispatcher. | sessions-trash-routing |
| `src/tui/tui-app.tsx` | Port | Thread callback through app props and submit handler. | sessions-trash-routing / typecheck:tests |
| `src/tui/tui-command.ts` | Port + adaptation | Bridge async restore to orchestrator, preserving existing app wiring. | sessions-trash-boundaries / typecheck:tests |

## Fork contracts

Normal summary pages reject Trash and nonpublic rows in SQL before projection, LIMIT and cursors. `keepId` retains the exception for an archived open chat, never for Trash. Pinned and pending rail entries must pass live admission before returning to a rail/picker or loading a pinned transcript. Explicit export/handoff IDs remain allowed as documented by #341; implicit selection skips archived, Trash and private chats across pages.

`listTrashed` is the explicit exception to normal list filtering. It returns at most 200 eligible summaries, newest move first, without loading transcripts. Preview columns are capped at 200 characters. Optional folder/exact-ID/prefix constraints apply before LIMIT; prefix ambiguity is checked over all eligible rows, including beyond the displayed page. Local terminal use is profile-wide like the rail; scoped callers can constrain a working directory.

Terminal restore takes the real runtime turn controller, refuses a busy chat and rechecks the issuing view lifetime inside the queue. An immediate store transaction compares the selected ID, birthId, Trash-event timestamp and working directory before clearing the flag. Changing birth or re-trashing invalidates the selection. No restore updates recency, creates a missing row or bypasses existing private/live-owner checks. Internal snapshot identity is absent from terminal output and HTTP session responses.

HTTP mutation retains admin authorization and pre-transcript private/unknown 404 admission, rechecks authorization and network folder scope inside the turn lock, and reports live turns as 409. The desktop HTTP list includes flags so its explicit Trash view can render them; restricted rows keep redacted titles/content.

W14.2 owns incremental invalidation: Trash/restore writes notify only the affected ID even when updatedAt is unchanged; external commits change the revision. No global cache reset or index rewrite is introduced. Existing per-birth tombstones, stale-save rejection, new-birth reuse, incognito isolation and 30-day tombstone TTL are retained. The terminal does not automatically purge Trash; tombstone expiry is a separate store policy.

## Fail-before and verification

Before source import, `session-summary-trash.test.ts` failed 3/3 tests and `sessions-trash-routing.test.ts` failed 9/10 tests (bare picker remained green). After adapted source import, four focused files passed 28/28 tests.

Before fork boundary hardening, `session-trash-list-boundaries.test.ts` failed 12/15 tests and `session-trash-boundaries.test.ts` in the TUI module failed 7/7 tests. With SQL admission and queued snapshot restore, six files passed 50/50 tests. Commands use `npx vitest run <explicit files> --maxWorkers=1`; one dedicated worker executes focused suites serially.

Rail regressions first failed 4/5 tests (the SQL-page control passed); two additional first-prompt cases for nonpersisted incognito/private chats also failed. HTTP regressions failed 3/3 tests: restore returned 200 after folder scope changed while acquiring the lock, and restricted desktop rows lacked both Trash flags. After adaptation, all nine focused source/new regression files passed 62/62 tests. The two real-SQLite W14.2 cache cases passed without changing the index: local and external Trash/restore update title/text/FTS-snippet eligibility even at unchanged updatedAt and in the presence of stale saves.

| Fork commit | Point and fail-before evidence |
| --- | --- |
| `e466b793c` → `db18a448c` | Tests first, then adapted source `-x`: summary Trash/cursor/keepId (3 failures) and slash routing (9 failures). |
| `c4aa1b38a` | Public admission before SQL LIMIT, scoped summaries and snapshot restore: `src/session/session-trash-list-boundaries.test.ts` (12 failures); snapshot cases also exercised by the TUI boundary file below. |
| `04eb2439d` | Queued restore and issuing-context lifetime: `src/tui/session-trash/session-trash-boundaries.test.ts` (7 failures, real store and controller). |
| `c0d75351c` | Pins and pending first prompts: `src/tui/rail-session-trash.test.ts` (4 initial failures, plus 2 nonpersisted private/incognito failures). `src/tui/session-rail/session-search-trash.test.ts` adds 2 passing equivalence cases for existing W14.2 invalidation. |
| `7ffe75cd7` | Network scope under enqueue and withheld desktop list flags: `src/http/route-session-trash-scope.test.ts` (3 failures). |

Focused checks ran serially through one worker on native Windows: 9 files / 62 tests, 10 files / 97 tests, then 13 files / 194 tests, all passing. The last block repeats the two fixture files after type corrections; these are 353 successful test executions, not a claim of 353 distinct tests. Persistence checks include `session-store`, `session-trash-boundaries`, `session-birth-migration` and `session-search-trashed`. CLI checks cover export, handoff, constraints, headless resume/security. HTTP/TUI seams include existing Trash admin/private/unknown/409 checks, rail paging/deferred/archived behavior, slash/menu routing and picker search. `project-evidence-revision.test.ts` passes 5/5 without changes.

| Required check | Result before main integration |
| --- | --- |
| `npm run lint` | Pass |
| `npm run imports:check` | Pass: 2,820 modules, 11,854 edges, zero cycles/exceptions |
| `npm run typecheck:tests` | Pass: 665 existing explicit debt diagnostics, no new errors or allowances |
| `npm run docs:check` | Pass: 420 active files, 21 instruction files |
| `scripts/run-windows-core-tests.test.ts` | 5/5 pass; added whole test files beside existing Trash/session/HTTP entries, retaining every existing registration |
| `node scripts/run-tests.selftest.mjs` | 10 registry checks pass; no quarantine changes |

The full CI/Windows gate is not claimed as run locally. W35.2 is now integrated through main `d95703c62`; publication still waits for W35.3/4. Merge-candidate CI and independent review remain separate steps.

## Independent review follow-ups

The first independent local review tested head `5e98e1796e9838e2a82a590a31e350220e94977b`. Its external evidence package `W143a-1969-review-20261201.zip` is read-only input and remains unchanged (SHA-256 `F39F7EC69C290CD3914C42A7285D73B511FC7F6DB78BFABEBE71CDF1797D3ED1`).

P2 ordinal selection: `src/tui/session-trash/session-trash-ordinal-snapshot.test.ts` first failed 3/4 tests. A second SQLite connection moved Beta into Trash after Alpha was shown as number 1, and both the helper and cross-chat orchestrator path restored Beta. The no-list case also restored a row. The fix returns the displayed snapshot from the list helper and records it only when the issuing chat still receives that list. Numeric restore uses that chat-birth-bound snapshot, never a new order; absent snapshots trigger an explicit relist instruction. Full-ID/prefix selection and the existing locked birth/event/folder checks remain. The refresh-list control continues to select Beta when it is actually shown as number 1. The whole regression file is registered beside the other terminal Trash tests in the Windows manifest.

After the ordinal fix, ten focused files passed 85/85 tests, including all four new ordinal cases and the existing command, lock/snapshot boundary, routing, rail and cache regressions. The existing numeric-command fixture now explicitly displays the list before restoring its number.

P2 legacy incognito arrays: `src/session/session-incognito-legacy-array.test.ts` first failed 4/10 tests. Directly injected legacy payloads with `incognito: []` or an array containing an object appeared in the new Trash/summary projections and consumed the one-row limit. The real loader, `getSessionPrivacy` and `listRecent` already treated these rows as private. The new shared projection predicate now excludes both array and object markers before titles, first prompts or LIMIT; null and scalar controls retain their existing visibility. No transcript load is needed for either projection. This change addresses the legacy-data contract of the new lists; it does not change or make a claim about the older search classifier or an ordinary API ingress vector. The whole regression file is registered beside the session Trash boundary tests.

After the legacy-array fix, nine focused files passed 81/81 tests: all ten legacy-marker cases, summaries/Trash lists, the 21 birth/tombstone/incognito boundary cases, store and birth-migration regressions, displayed ordinals and Windows manifest checks. The quarantine registry self-test passed all ten checks, with no registry or gate-threshold changes.

| Follow-up commit | Permanent fail-before file |
| --- | --- |
| `41c9e4dc8` — displayed ordinal selection | `src/tui/session-trash/session-trash-ordinal-snapshot.test.ts`: 3 failures / 1 passing refresh control |
| `3637925f4` — normalized incognito admission | `src/session/session-incognito-legacy-array.test.ts`: 4 array failures / 6 passing object/null/scalar controls |

## Main integration for the second review

After both fixes, origin/main was fetched again. The effective head was `d95703c62b59767e2d1810ac84cb6a5a7fdadf0d`, including #356/#362/#361/#360/#359 and the newly merged #365. Merge `6f8a98e0b1f1fb3004e3c0f73295250e016ddcc9` retains both the Trash parser and W35 keys-help import at the only conflict. All 367 test paths registered by that main's Windows manifest remain present alongside this port's additions. No dependency lockfile changed. Main's CI budget is retained without a threshold change in the W14.3a delta. W35.3/4 remain the publication barrier; this local head is for a second independent review, with no self-approval or merge of the port.

Post-merge verification used the same single worker, sequentially: 12 TUI/P2 files passed 195 tests, then 7 HTTP/session/Fusion/Windows files passed 56 tests. Total: 19 distinct focused files and 251 tests, all passing. This includes the new permanent regressions, both sides of the slash/keys-help import collision, HTTP bootstrap on the integrated main, 21 birth/tombstone/incognito boundary cases, birth migration, project-evidence revision (5/5) and Windows manifest (5/5). The quarantine registry self-test passed all ten checks. No massive directory suite or concurrent test worker was used.

| Required check after main integration | Result |
| --- | --- |
| `npm run lint` | Pass |
| `npm run imports:check` | Pass: 2,827 modules, 11,874 local edges, zero runtime cycles/exceptions |
| `npm run typecheck:tests` | Pass: 5,676 roots, 133 test TSX, 665 existing explicit debt diagnostics; no new errors or allowances |
| `npm run docs:check` | Pass: 423 active files, 21 instruction files; links/metadata/pointers/archive coverage valid |

Compared with integrated main, the W14.3a delta leaves the excluded code areas, the three stronger CLI equivalents and workflow thresholds unchanged. The review ZIP digest above is unchanged. Both P2 commits and the integration/evidence commits use the noreply committer. No branch push, PR update, self-approval or port merge was performed for this second-review handoff.

## Final integration after W35.4

The coordinator reported a positive independent R2 on
`3468995b8b33a11e0a135c543bef0012746a6fe4`: the two P2 regressions and its
then-current integration passed. That receipt covers only that tree. It is not
used as evidence for the following integration.

After #357 merged, origin/main was fetched once at
`a2c13dfa107bc83f5676c4265df8038a31fed20c`, which includes W35.1–4 and
W17.1/#363. Merge `f8257ccc8817642e3426c1fe95b39091e0b55a63` integrates that
complete base. #351 remained open and was not imported. The only conflict was
adjacent triage rows: main's W14.1c/#371 record and this port's W14.3a record are
both retained. All source merges were automatic. No additional code from other
series was copied or rewritten.

Against that main, the orchestrator, submit, slash, menu and app/command wiring
delta contains only the Trash additions and admission guards. Queue movement,
menu/help/pet, FIFO, rewind fingerprints and ownership remain main's code. The
store delta adds only the Trash summary/restore methods and their prepared query;
birth/tombstone/incognito implementations are unchanged from main. All **406**
base Windows test paths remain; the port registers fifteen whole test files
(**421** total), including the newly exercised submit and steering fixtures.
No workflow threshold, timeout or quarantine change is made.

The inherited lockfile was aligned with
`npm ci --offline --ignore-scripts --no-audit --no-fund` (557 cached packages),
then native SQLite SELECT succeeded in memory. No download, native build,
browser or provider was used.

Two permanent integration extensions exercise the actual new seams without
changing production: five cases use a displayed numeric list, mutate its target
through another SQLite connection (birth, Trash event, folder, privacy or a
legacy incognito array), then assert refusal and byte-for-byte unchanged stored
payload; two submit cases route the typed list/restore commands solely to the
Trash adapter while queue/pet state is present. These are positive integration
controls, not new fail-before claims. The original P2 RED evidence remains in
the table above.

One newly exercised integration fixture failed before its correction: the
ordinary-turn steering test emitted two `session list unavailable` notices
because its simulated store lacked `hasSession`. The same eight-test file
passed on an isolated exact main `a2c13dfa1` checkout. Commit
`366594a7b8f65ff1dc292b0ac51d28afcfa96218` adds only `hasSession: () => false`
to that in-memory, nonpersisting fixture; the assertion requiring no extra
messages is unchanged. No production fallback or admission relaxation was
introduced. The main comparison used a temporary dependency junction, no
installation or source edit; both owned fixture paths were removed afterwards.

The immutable first-review package still has the SHA-256 stated above. Canvas
#378 remains a separate frozen branch and is absent from this tree. This
integration requires a new independent delta review before any port merge;
neither earlier R2 nor these implementation checks constitutes approval.

Final focused verification on the integrated tree is **514 distinct tests in
35 files, all passing with zero skips**, through one worker sequentially:

- Nine P2/list/Trash files: 68 tests, counting the final nine-case ordinal file
  once (the first block had 63 tests before its five integration controls).
- Twelve TUI files: 294 tests, including the corrected steering fixture,
  submit/slash/menu/help, queue movement and draining, pet inputs, and rewind
  ownership/fingerprints. The one earlier fixture failure is retained in the
  RED log, not hidden by summing successful executions.
- Thirteen HTTP/runtime/session/Fusion/manifest files: 140 tests, including
  FIFO, acquire cancellation, shared rewind service/contract, admin/private and
  scope admission, birth migration and tombstone regressions.
- The explicit HTTP Trash-admission file adds twelve tests: four named-token
  roles, six private/incognito/unknown-before-load equivalence cases, busy
  controller ownership and live-owner discovery returning 409 under the lock.

The final steering/manifest rerun passes 13/13; those repeated cases are not
added to the distinct total. The registry self-test passes 10/10 with no
quarantine change. Logs are the external `w143a-final-{p2,tui,seams}.log`,
`w143a-final-ordinal-integration.log`, `w143a-steering-main-comparison.log`,
`w143a-final-steering-manifest.log` and `w143a-final-quarantine-registry.log`.
The twelve HTTP admission checks are in `w143a-final-http-admission.log`.
The global Linux suite and complete Windows gate remain CI work; no local
global-suite claim or timeout increase is made.

| Required static check on the final integrated tree | Result |
| --- | --- |
| `npm run lint` | Pass |
| `npm run imports:check` | Pass: 2,857 modules, 11,987 local edges, zero cycles/exceptions |
| `npm run typecheck:tests` | Pass after the final fixture edit: 5,750 roots, 135 test TSX, 665 existing debt diagnostics; no new errors/allowances |
| `npm run docs:check` | Pass: 433 active files, 21 instruction files; links/metadata/pointers/archive coverage valid |

## CI follow-up: rail-refresh fake store

Linux CI on `a4570548102d7500416313a2b550772d4247e12e` failed the ordinary
teardown/queue assertion in `chat-orchestrator-rail-refresh.test.ts`. B2 isolated
the cause before author changes: original fork 7/8 passing, exact main
`a2c13dfa107bc83f5676c4265df8038a31fed20c` 8/8 passing. The fake store omitted
`hasSession`, called by the new pending-row admission check before the simulated
close. Its missing-method notice remained in the feed and violated the existing
quiet-teardown assertion. The failure was not established by assuming a fake
problem from the assertion alone.

B2 also supplied two passing probes with a genuinely closed SQLite store and
correct queue draining. The author independently compared the unchanged test
on detached fork/main copies and prepared a real-store probe outside this
checkout; those results are recorded separately from the fake correction.
The existing real closed-store test and every assertion remain unchanged.

The authorized correction is one fake method, `hasSession: () => false`,
consistent with this harness's in-memory chat and absent stored rows. Production,
closed-handle recognition, error reporting, FIFO and admission guards are not
changed. This is separate from the earlier steering fake fix. The 514-test
integration and four static checks above remain historical results on the
previous head; no broad rerun is claimed for this one-line test-only change.

The focused file now passes **8/8** with all assertions retained
(`w143a-rail-refresh-fixture-green.log`). The author's unchanged-fork and exact
main runs are preserved in `w143a-rail-refresh-{fork,main}-baseline.log`.
The independent author probe passes with native SQLite open before close and
closed afterwards: `first` then `second` start, the parked queue drains to empty,
the feed stays empty, rail repaint count stays at two, both tails log only the
closed-handle debug diagnostic, and no unhandled rejection occurs
(`w143a-rail-refresh-real-sqlite-clean-feed.log`). This probe uses the real store
and does not simulate `hasSession`; it runs only in an external detached copy.
The earlier minimal probe log is also preserved, including its two unrelated
pre-close skills/plugin setup notices, which are absent from the completed
hermetic probe. These are scoped teardown proofs, not a global production
correctness claim. No other suite or static gate was repeated for this follow-up;
the fake's one boolean-returning method introduces no type/interface change.
