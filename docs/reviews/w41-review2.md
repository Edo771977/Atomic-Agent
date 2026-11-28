# W41 second review follow-up

Status: current
Owner: docs/reviews/

PR [#305](https://github.com/Edo771977/Atomic-Agent/pull/305); independent branch from main, merged through `eba996c77`. Each correction is a separate noreply commit.

| Point | Commit | Test-first evidence |
| --- | --- | --- |
| Pending-exit identity | `132a33284` | `core-pending-exit-expiry.test.ts`: four failures before the fix for identity capture, reused live PID start time, executable mismatch and the ten-minute unknown-identity cap. A further fail-before case pins a matching process beyond that fallback age. `core-process-identity.test.ts` covers bounded Windows probes, partial identity, read failures and preservation before unload. |
| Client/daemon PID reading | `db52a564e` | `daemon-lifecycle-pid-state.test.ts`: the client reported alive for an awaitingExit record with a stale PID mirror before the shared reader. Both client reads now agree with diagnostics; existing start/load and pre-boot tests remain covered. |
| Closed 401 provider type | `e798cbe9f` | `llama-server-401-echo.test.ts`: the authentication_error code was undefined before the fix. The closed type now survives as code/body.type; arbitrary types, messages, echoed keys and foreign identifiers do not. Silent and oversized bodies also have bounded reads. |

Process identity is captured while an authenticated Core session is still owned: after load/status refresh, and before legacy-session, cancellation or retired-version unload. It is never recaptured after unload. Records persist optional `pidStartTimeMs` and `pidExecutable`. Windows reads start time and process name with a hidden two-second bounded probe; Linux/macOS reuse the existing start-time reader and read an executable name. Unreadable identity remains conservative.

A changed start time or executable discards the stale record without signalling its PID. Matching start time keeps waiting for real release, even beyond ten minutes. Unknown identity uses the original bounded release wait and a ten-minute age ceiling. Pre-boot records remain stale. Linux start-time comparison allows one 10ms clock tick for uptime-derived wall time; Windows timestamps compare exactly.

Client liveness and daemon diagnostics now share Core-record/legacy-mirror selection; awaitingExit suppresses stale mirrors. Start/load locks and start-pending markers retain their existing precedence. HTTP 401 metadata is reduced to the same closed provider-type vocabulary used in reports; the metadata read is capped at 8KiB and 250ms. Free-form body text is never retained.

## Final verification

All four required static checks passed after the merge of main `eba996c77`: lint, imports, test types (666 existing diagnostics, no new errors) and docs. The full required scope completed on Linux / Node 26.13.1: **482 passed (482) files; 6306 passed | 3 skipped (6309) tests**. Command: `npx vitest run src/llm src/local-llm src/runtime src/agent/turn --maxWorkers=2`. No files were excluded, and no quarantine or skip policy was changed. The #283 absence guard is included and passed.

The additional Windows error-reporting suite passed all 414 tests in 21 files, covering the shared closed type vocabulary.

This round does not claim a fresh full Windows result. Earlier Windows failures/incomplete attempts remain historical evidence in the preceding follow-up. [Current machine-readable verification](w41-verification.json).
