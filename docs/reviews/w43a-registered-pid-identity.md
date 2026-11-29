# W4.3a: registered process identity before signals

Status: current
Owner: docs/reviews/

Base: origin/main `624a424f9`, fetched 29 November 2026. Upstream #1953 source `26b27a38338ed779d32ead31964fe83c9041a76d` imported with `cherry-pick -x`.


**Initial import snapshot.** The behavior and validation below describe the first import, before review corrections. For the current contracts, commits and final results, see the [W4.3a review follow-up](w43a-review-followup.md).

## Fork adaptations

The upstream name check and non-Windows fail-open behavior are insufficient. The fork requires an identity recorded for the child just spawned from its known managed executable. A separate identity sidecar records PID, start time, full executable path and Linux's stable boot/start ID where available. Two asynchronous start reads surround the executable read. Both starts must agree; a missing field or read failure never permits a signal. Registration only occurs when the actual image matches the known launch path. A bare process name cannot authorize a stop.

The reader reuses W4.1/#327's asynchronous start reader and #323's stdin-closed PowerShell behavior. The shared executable/port helper now closes stdin too, and Linux executable reads are asynchronous. Windows identity is exact; Linux start time retains its existing one-tick tolerance, with boot/start ID preferred. Self and parent remain forbidden.

Legacy PID stops drop changed identities without signalling. An unknown identity stays for at most the existing ten-minute ceiling and cannot be killed at any age. The SIGKILL escalation rechecks identity. Committed known child identity is not inferred later from a name, pid file, process parent or backend directory.

Port reclaim requires registered identity before probing/adopting/stopping a legacy holder, then rereads the port owner and identity immediately before stopping. A holder without that registration is left alone and the port moves. Atomic Core keeps its authenticated lifecycle and the W4.1 pending-exit rules; this change does not signal Core-owned children.

No textual source conflict occurred. Existing synthetic-PID launch tests stub only identity registration: their fake children must not cause OS queries against unrelated real PIDs. Actual registration and stop paths are covered separately by the native tests. Fixed log reasons omit paths and foreign process text.

## Test-first evidence

Before import, four upstream stop regressions fail: reused Windows PID, unreadable Windows identity, self/parent and macOS non-engine PID all receive a stop. The upstream identity suite cannot load its absent module. After the direct import, all four registered-identity regressions fail: name-only authorization, PID reuse/executable mismatch, stale-record cleanup and the ten-minute unknown-identity boundary. Their passing expectations replace upstream's permissive non-Windows cases.

The new native suite runs actual renamed Node child processes, OS identity probes and loopback listeners. It verifies that an unregistered process named llama-server under a managed backend path survives chat stop, embedding stop, direct port-stop and port reclaim; its listener remains open. A child registered at spawn is accepted and stopped. Changed start time and another full executable path are rejected. No tests require downloaded model engines or external inference.

All new test files are whole-file critical entries in the native Windows gate. No reserved source area is modified.

## Validation

`npm ci`, lint, imports, test types and docs all pass on Windows / Node 26.13.1. Test types retain the same 666 existing debt diagnostics with no new errors. Imports have no runtime cycles or exceptions.

The complete requested Windows selection passes **1,427 tests**, with **2 existing failures and 18 platform skips**. Both failures (Linux ZIP symlink recreation and the Core symlink path fixture) reproduce on untouched main under the same permissions. They are not excluded or reclassified. The native Windows identity suite passes both real-process tests.

The complete requested Linux selection in a local Node 26.13.1 container passes **1,444 tests**, **0 failed, 3 existing Windows-only skips**, across 110 files. The standalone native Linux suite also passes both tests. All selections include `scripts/run-windows-core-tests.test.ts`.

[Machine-readable results](w43a-verification.json) retain the red stages, full non-green Windows result and comparison names. No new exclusions, increased timeouts or debt allowances were introduced.
