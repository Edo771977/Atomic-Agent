# W27.1: local usage history (#1831)

Status: current
Owner: docs/reviews/

Implementation/provenance notes for independent Codex review, not a review approval. Base: fork `origin/main` at `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`, fetched 1 December 2026 in an isolated `codex/w271-local-usage-20261201` worktree. [Reservation in #233](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7304993329). No source trailer, equivalent daily-history implementation or competing #1831/W27.1 PR was found on the base. Existing session/daily/Fusion cost tracking is retained, not counted as an equivalent import.

## Source chain and explicit adaptations

Upstream merge `7e699f869d2da2a9f08f26ea68b5617bac6be769` has exactly these two source commits, in order. Both were applied with `git cherry-pick -x`:

| Upstream source | Fork commit | Scope |
| --- | --- | --- |
| `e29f02a9ddc800dadbfa9b7d16e4ab73b784f674` | `b0227baad` | Daily local history, report, CLI usage and /usage pointer. |
| `1c37e4ba1478dac019324f460be56c00bdd8b696` | `2e0650699` | Preserve unreadable, malformed and future-version history before writes. |
| Fork adaptation | `e5e87d96f` | Accounting/estimate separation, explicit privacy ownership, direct Fusion replies, bounded and protected storage, cross-process transaction, CLI restrictions and Windows manifest. |

The runtime conflicts retain the fork's per-send daily request-budget ledger, model pins and provider policy. The removed upstream logical `recordDailySpend` hook is not restored: it would charge the same call twice. The import needs the `priceCompletion` import explicitly restored because the fork had already removed its old daily hook. S2's fault test now injects failure at bounded `readSync`, retaining its original preservation assertion; malformed-row fixtures are made complete for strict validation. Existing report assertions explicitly distinguish estimates from reported dollars.

Sources in an open candidate PR are not added to the main provenance count. #2051/W27.1a remains separate and can start only after this PR merges. Board #1884 → #2063 → #2109 stays later in the authorized queue. No analytics, telemetry, usage API, project/tool breakdown, savings, C1e or subagent.run implementation is imported here.

## Accounting and privacy

New unary/streamed text replies and direct Fusion escalation/judge replies use one recorder. Provider-reported dollars win over estimates and purported free-link labels; an explicit zero preserves local/plan classification. Configuration/catalog dollars occupy separate estimated fields and column, never reported cost or savings. Cache counts are clamped to prompt counts. No checkpoint, session seed or usage-forwarding event appends history. The seed/forward/resume fixture carries $9 already accounted, performs two fresh $0.30 calls, and observes $9.60 in the session but only $0.60/two calls in history. Existing [request-budget ownership and settlement](../../src/runtime/docs/request-budgets.md), [C1d checkpoint contracts](c1d-profile-loading.md) and [W2.1 turn ownership](w21-turn-lifecycle.md) remain unchanged.

Bootstrap authorizes persistence only for a known ordinary chat, using the existing bounded explicit worker-to-parent mapping, active incognito marks and stored privacy. Unknown/missing/error states fail closed, including forged prefix-shaped IDs. A completion observer now captures explicit ownership and the stored birth before inference, then revalidates that birth, privacy and active mark at completion. Routing IDs never authorize persistence; normal steps and /btw declare a history owner and draft /btw declares none. Incognito first turns and workers never open/write history. Anonymous/background calls without a known ordinary owner and vision-only requests are outside this text-completion report. Aggregate daily-spend enforcement retains its existing independent incognito exception.

No prompts, replies, session IDs or paths are written. Provider/model identifiers are bounded; absolute paths and URLs use a coarse hidden projection, and sensitive IDs use the shared live known-secret masker before persistence. Hidden IDs may merge into one row. The history file and complete write-artifact directory join the existing state-secret inventory. Marked tool children cannot read cross-session usage. As with export, this marker is advisory metadata, not same-account process attestation.

## Persistence and availability

JSON reads and writes have a 2 MiB ceiling; rows have 256-byte IDs, a 100-row daily ceiling and a 4000-row total ceiling; retention is at most 400 days. Oldest days are pruned to fit global row/byte bounds. Invalid/oversized/unreadable/future files are preserved. Reads reject links and non-regular files and use a capped descriptor buffer even if the file grows. Writes use owner-only temporaries and the fork's flushed-write, Windows rename-retry and directory-sync helpers. POSIX modes have the existing Windows limitations.

An SQLite immediate transaction, through the existing native loader, serializes the whole read/modify/rename across processes. Rename alone is not claimed to serialize writers. Process death releases SQLite locks without PID or age takeover. The next writer cleans UUID temporaries under that lock with a capped directory scan; mutex files contain no usage identifiers. A successful JSON rename is acknowledged even if a later commit/cleanup fails, avoiding a false refusal followed by duplicate retry.

The optional report is best effort. SQLite has a 250 ms busy timeout; opening/validation, recovery, filesystem I/O, fsync and rename retries add time, so record() has no absolute 250 ms wall-clock ceiling; a refused/failed record returns false, preserves earlier history and does not fail or retry the model completion. Sustained contention can omit calls. The concurrency test retries explicitly refused transactions outside the synchronous call and checks all 80 acknowledged writes; it does not claim that every unacknowledged call persists. A crash before rename can lose the current call; after rename its aggregate survives. This is not a billing statement and does not replace daily/turn budget enforcement.

## Tests before code

| Change | Observed fail-before |
| --- | --- |
| First source | The three new upstream store/report/CLI suites fail to load on main because the implementations are absent; 21 tests pass after S1. |
| Second source | Exactly two upstream preservation tests fail against S1: read failure loses earlier rows; malformed/future file is overwritten. |
| Fork store/CLI boundaries | Eight initial storage cases and four CLI/state cases fail against the source port. The four-process loop preserves only 30/80 increments before serialization; estimates mix with bills; cache counts exceed prompt counts; IDs/rows are unbounded; marked tool children read state; huge --days throws. |
| Private unary/streamed calls | `runtime-inference.test.ts`: denied owners persist two rows/calls before the privacy gate; explicit budget-owner calls never reach the injected gate. After resolving the mechanical missing import, both semantic assertions fail before the gate implementation. |
| Direct Fusion | `runtime-tool-catalog.test.ts`: the existing daily-limit escalation/judge fixture expects two history callbacks but observes zero. |
| Privacy ownership | The new privacy suite fails to load before its explicit ownership policy exists; positive ordinary-worker and negative private/first-turn/missing/forged/error cases pass afterward. |
| Zero-cost serving class and identity projection | Two additional store cases fail before the correction: local/plan zero is classified cloud, and synthetic absolute paths, URL userinfo and configured secrets persist. |
| Crash/restart | The exclusive-create prototype leaves an orphan lock: two later calls block for 10,016 ms. The SQLite replacement passes restart and the <500 ms two-call budget. |
| Interrupted tmp cleanup | The owned UUID temporary file remains before recovery cleanup; it is removed on the next transaction afterward. |
| Post-rename acknowledgement | A simulated post-rename sync failure throws before the acknowledgement fix, despite the replacement already being present. |
| Global row retention | The 4000-row fixture refuses the next day's first call before oldest-day pruning; it accepts and retains the new day afterward. |

No test debt allowance, quarantine, skip or exclusion is added. New tests are whole-file entries near the existing budget/session group in the Windows manifest. Ordinary implementation validation is not the independent Codex review requested by #233; no self-approval or merge is performed.

## Verification

The focused Windows run uses one Vitest worker. Machine-readable commands/results are in [w271-local-usage-verification.json](w271-local-usage-verification.json). Lint, import boundaries, test types, docs and the Windows manifest are checked separately; no full Linux suite or live provider claim is made.

The independent review at 269b38b found three issues in this initial candidate. See the [separate corrections and current verification](w271-review-followup.md); the original test totals above describe the original snapshot.
