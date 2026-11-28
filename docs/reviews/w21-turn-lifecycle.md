# W2.1: turn lifecycle after C1

Status: current
Owner: docs/reviews/

Base: `origin/main` at `9b5e72d43`, fetched on 28 November 2026 into a dedicated checkout. Origin is `https://github.com/Edo771977/Atomic-Agent.git`; upstream is `https://github.com/AtomicBot-ai/atomic-agent.git`. This completes the lifecycle work deferred by #300 until C1 #298 landed, for #233.

## Provenance and conflicts

Tests were committed first in `d38f473f9`. Each upstream commit was then imported with `git cherry-pick -x`:

| Upstream source | Import |
| --- | --- |
| `f6068f4824db2b3192660ebddab2e64a3fde2057` | `283bc27a2` |
| `10f775bbfb83a96a67b458ea9b93dd95f03d87b8` | `634c52b4d` |
| `940e9f45aa56936d01795470e4e9825f838c17f6` | `d2b552b7a` |
| `377cb0cf124270542e90f3dbc0a3839942ffa7ad` | `c9fc30e3f` |

The #1761 chain stays together. Its test hunks were already present in the test-first commit. Conflict resolutions keep the fork's shutdown phases, memory-guard crash accounting, serve-key cleanup, live read taint, director/reviewer/project routing and C1 worker ownership. The upstream file-index shutdown wrapper and elicitation cleanup are not introduced as hidden prerequisites; the fork's existing shutdown facade and deferred features stand. The SDK README remains absent, as on the base; no SDK is introduced. The sidecar retains the fork's per-message options and already-locked `executeTurn` call. Project resume also constructs `TurnCancelScope`.

The fork already renewed its controller after ordinary cancellation. #1841 improves the synchronous boundary: the new signal is installed before old abort listeners run. A real sidecar handler test sends a message from such a listener, observes three actual executions for four submissions (the pre-cancel queued message is dropped), and counts exactly four enqueues. The existing direct seam test asserts that `executeTurn` never calls enqueue.

## Seven invariants and tests before code

| Invariant | Evidence |
| --- | --- |
| 1. Human Stop and serve quit remain distinct | Upstream chat and thrown-turn tests fail on the base. Lifecycle tests also fail because `isStopping` is absent. With the direct port, `W2.1 never turns an earlier human Stop into a serve quit while unwinding` fails. The fork captures attribution at abort, instead of reading a later lifecycle flag when the transport finishes unwinding. Serve shutdown tests observe begin notification before connection close, for clean and memory-guard exits; removing the notification makes both fail. |
| 2. Tasks resume through the durable runner | Task turns keep their own ending during serve quit. The extended TaskRunner shutdown test checks a due pending task, a resume plan retaining its checkpoint and crash budget, and no separate `interruptedChatTurn`. Existing task-resume, owner-recovery and turn-recovery tests remain in the required suite. No task-store implementation is changed. |
| 3. A new sidecar signal after cancel | Upstream scope tests initially fail to load because the class is absent. The real sidecar test independently fails on the base when a message arrives inside an abort listener. After import, its new signal is distinct and live. Teardown still aborts without rearming. |
| 4. Cancellation reaches owned work | Parameterized shared-runner tests exercise both Fusion and subagent origins. Through registry dispatch they start the production shell tool, a real child and grandchild, and a pending loopback fetch fixture. Parent cancel aborts the worker signal, settles dispatch, closes the request socket, stops both PIDs and clears the approval policy. The initial restricted run cannot start this work; the process-enabled verification passes both cases. Network transport here is an explicit loopback fixture, not a change to production HTTP policy. |
| 5. One next turn, one FIFO | The actual sidecar handler test counts executions and enqueues, including reentrant arrival during cancel and a later normal message. Existing `executeTurn` ownership and concurrency tests retain the fork's split between public `runTurn` and the already-held sidecar lock. |
| 6. Cancel during lock acquisition is retained | `turn-controller-acquire-cancel` aborts exactly when the wait removes its listener after the lock promise settles. On the base the body incorrectly runs; the dispatch recheck rejects with the original abort reason and the next body starts once. |
| 7. Typed errors and private client messages | A thrown TypeError and its RangeError cause retain identity and prototypes. Router and session-failure tests initially expose fixture tokens and Windows/POSIX paths. Client boundaries now emit fixed text and retain categories and stable refusal codes, with no raw stack. Step-error forwarding is driven through the real sidecar callback; reverting its boundary fails the test. |

The existing cancellation paths in the C1/Fusion runner are retained. These are cancellation-aware subprocess and network proofs, not a claim that arbitrary third-party code which ignores its signal can be forcibly stopped by JavaScript. Existing bounded shutdown and dispatch grace behavior remains in force.

Negative controls in a separate base checkout replace the shared runner's parent signal with an independent short deadline, disable clean task resume, and map the public already-locked seam to `runTurn`. All four selected assertions fail: both worker origins lose the immediate parent abort, the task is incorrectly fresh, and the seam unexpectedly enqueues. The checkout is restored afterward. These controls cover behavior already present in the fork, without changing its worker or task-store implementation.

The first lock probe used an unsuitable identity matcher; that result is superseded by `red-lock`, which deterministically reproduces a dispatched body after cancellation. The process fixture uses a five-second startup observation bound on Windows; the suite's existing test timeouts are unchanged. The base and direct-port evidence remain separate from final verification.

## Verification

The compact [verification record](w21-verification.json) records counts, named failures, base comparisons and test-first evidence. Required checks are reported independently; a pre-existing main failure is not reported as a passing command.

Pass: `npm ci`, `npm run lint`, `npm run imports:check` (zero runtime cycles and exceptions), and `npm run docs:check`. The archived documents were restored to their original Git bytes to avoid Windows CRLF checksum changes; their committed content is unchanged. `npm run typecheck:tests` remains non-green on both branches with the identical two TS2345 diagnostics in `src/agent/step-executor.test.ts`, for missing `toolTransport` and `toolCallAdapter`. No new diagnostics or debt allowances remain.

The exact required selection, with additional default/JSON reporters, completed on Windows:

| Checkout | Passed | Failed | Skipped | Files |
| --- | --- | --- | --- | --- |
| W2.1 | 5,538 | 34 | 42 | 441 |
| Base main | 5,519 | 34 | 42 | 438 |

All 24 selected invariant assertions pass in the broad W2.1 run, including both real process/network worker cases. The final focused client/order/lock check passes nine tests. The full suite is not green: 32 of its 34 failing names also fail on the base. The two differences are the candidate promotion journal and nested private Git isolation; both pass on each checkout with one worker and their original timeouts (two tests per checkout). There are no unclassified W2.1 failing names. The base also has two failures which pass in the W2.1 broad run; the JSON retains them separately rather than treating them as fixes.

The two timeout reruns do not turn either broad run green. No production changes are made to the candidate/Git fixture areas to explain away timing variance. Historical focused runs before the safe startup label correction are retained and explicitly superseded by the final guard check and the broad run.

## Final alignment with main

While the broad runs completed, main merged #310 and #311 and advanced to `d9a07c0165e970f71e31d9c30573d8fc077af497`. After opening #314, merge `f76504e30` incorporates that main. The only conflict was adjacent triage rows #1841 and #1847: W2.1's row and main's W14.1 row are both retained. The PR diff still changes only the three W2.1 triage rows and its fork-differences paragraph; reserved implementation areas have no diff against main. No W2.1 production change is made in this merge.

After alignment, the focused selection covering every changed test, the full sidecar area, FIFO tests and both real worker process/network cases passes **219 tests, zero failures and zero skips**, including all 24 invariant assertions. Lint, imports and docs checks pass again; test types retain the same two pre-existing TS2345 diagnostics. The broad counts above remain the paired comparison against the initial `9b5e72d43` base, not a claim of a second broad run after the merge. Package and lock files are unchanged.

The docs/user changes are limited to the W2.1 paragraph and the #1761, #1841 and W2.1 triage rows. Reserved export, model, shell, verification, import, setup-share, task-store, profile and plugin implementation files are unchanged.
