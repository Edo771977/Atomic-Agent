# W4.1 review corrections

Status: current
Owner: docs/reviews/

PR: [#305](https://github.com/Edo771977/Atomic-Agent/pull/305). Merged main `9b5e72d43` in `c2de5df7c`, preserving both W2 and W4.1 in `fork-differences.md`.

| Point | Separate commit | Test-first evidence |
| --- | --- | --- |
| Cancelled-load test on Linux | `0902558f6` | The existing `keeps ownership when a cancelled load unloads a server that has not exited` failed with ENOENT on actual Linux before the test explicitly simulated `win32`. After the fix it passes on Linux. Production POSIX cleanup is unchanged. |
| Reused PID / old awaiting-exit record | `a7c6879a0` | All four cases in `core-pending-exit-expiry.test.ts` failed before the fix: pre-boot identity, year-old record with unavailable boot time/new port, stop cleanup, and unsafe termination advice. |
| Echoing 401 | `79ec25ea3` | Both real loopback-server cases in `llama-server-401-echo.test.ts` failed before the fix, with state `running` and `unknown`, including the refreshed key. |
| Pending PID diagnostics | `727a6b69c` | The new `daemon-lifecycle-pid-state.test.ts` assertion failed by reporting `alive` for `awaitingExit`; it now reports `no_pid`, even with a leftover mirror. |
| Independently started server in managed mode | `6202be661` | Documentation-only clarification in `src/llm/README.md`: use external mode for an independently started keyed server. The no-credential policy on a managed port with a certainly absent engine remains unchanged. |

The pending-record check reuses `writtenBeforeBoot` and imposes a 24-hour age ceiling. Expiry removes the record and matching mirror only; it neither probes nor signals the reused PID. Fresh records retain the bounded process-and-port wait. The refusal contains no PID or instruction to terminate an unverified process. Normal load/port/Core ownership checks still apply after expiry.

401 response bodies are discarded before error formatting, so a competing listener cannot place configured or refreshed keys, response text or a private response type in the message or its cause. Key/start/load advice remains the fork's fixed wording. Other HTTP statuses retain their existing diagnostic parsing.

Actual Linux verification used an isolated Debian container with Node 26.13.1, the lockfile and separate Linux dependencies: **18 tests passed** across `core-pending-exit.test.ts`, `core-pending-exit-expiry.test.ts` and the real-server echo tests. TLS verification stayed enabled; only a public CA already trusted by the host was supplied to dependency installation. No model process or user data was used.

## Final verification

All four static checks passed after merging main. The test-type baseline is now 667 diagnostics from main, with no new error. The required suite completed: **6 failed | 475 passed (481) files; 7 failed | 6259 passed | 20 skipped (6286) tests**. It is not fully green on this Windows host: all failures reproduce on unchanged main `9b5e72d43` (symbolic-link/zip permissions, the write-out fixture and, when present, the CLI start timeout). No test or quarantine exclusions were added.

[Machine-readable verification](w41-verification.json).

The [second review follow-up](w41-review2.md) supersedes the affected identity/redaction rules and records current validation.
