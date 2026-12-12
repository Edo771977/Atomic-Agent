# Night 18: final Windows UIA timing attempt

Status: current
Owner: docs/reviews/

**Executed on 12 December 2026**, base main 179e99ea02, against our own inert
WinForms only. Three complete series: **0/20, 0/20, 0/20**. Every failed attempt
is retained. The owner criterion 60/60 is not met, so #1680 Windows is **closed
with this limit by owner decision**. No production reader/option/consumer ships.

## Budget hypothesis and clocks

The original watchdog starts at parent spawn and expires at 5 s; it includes
PowerShell startup, assembly loading, stdin parsing, UIA, process exit and event
delivery. Three instrumented native attempts with that original budget also fail.
The helper now emits and flushes an explicit ready signal after assemblies and
target parsing, before window/identity/tree work. Parent spawn/spawned and every
phase receipt are separately timestamped. These are two monotonic clocks, not
synchronized absolute timestamps: native durations cannot simply be subtracted
from parent timestamps to claim a pure delivery delay.

The diagnostic script separates **15 s startup**, **5 s UIA work after ready**
and a new conservative **5 s exit/close bound**. The parent watchdog starts on
ready receipt; a successful helper exit must also show at most 5 s on its own
ready-to-exit clock. Kill stays 2 s, fixture startup 15 s, WMI audit 10 s and all
output/node/depth limits stay unchanged. No production timeout is changed.
Unknown/reversed/duplicate readiness diagnostics refuse. Cancellation remains
binding even after an exit marker. Native close is measured separately.

The measurements justify separating the charged phases, **not** attributing the
historical failure or increasing the UIA work budget. Native identity work alone
can consume several seconds before tree/second identity completes. On timed-out
helpers without an exit marker the remaining native duration is **unobserved**;
parent timeout does not distinguish blocked UIA, late exit or late delivery.
The original night-17 repetition's cause is still not attributed. A local gate
and status commands also ran on the host: these are observations under this load,
not an isolated scheduler/antivirus experiment.

| Phase / clock field | Observations | Min / median / max ms |
|---|---:|---|
| spawnMs | 179 | 8 / 11 / 18 |
| spawnedMs | 179 | 8 / 11 / 18 |
| nativeReadyMs | 179 | 73 / 84 / 118 |
| parentReadyMs | 179 | 371 / 419 / 543 |
| nativeWorkMs | 119 | 3256 / 3848 / 4758 |
| nativeExitMs | 119 | 3332 / 3940 / 4842 |
| parentExitReceiptMs | 119 | 3637 / 4291 / 5192 |
| parentProcessExitMs | 179 | 3656 / 4565 / 9081 |
| parentCloseMs | 179 | 3656 / 4565 / 9082 |

`nativeWorkMs` and native exit statistics cover only helpers with both markers,
mostly identity probes; they do not fill in missing capture exits. Null in the
dataset means unmeasured, never zero or success. Full per-phase values and parent
receipts for all attempts are in the [compact evidence](upstream-import-2026-12-12-night18-uia.json).
The metadata pins SHA-256 of the full local native outputs; each iteration is one
JSON row, with all phase/receipt events retained and no names, values or identities.

## Conditions and retained limits

All 60 full acquisitions fail, so ordinary readability, all-sink sentinel absence,
60 consents and path acceptance are **not certified**. The native harness attempts
spaces/Unicode, junctions, native 8.3 and logical non-C subst in each series;
a junction is not a true symlink and subst is not a physical non-C volume.
Failed rows do not preserve the consent count: approvals were simulated through
the real gate when reached, not real human decisions and not 60 attested consents.
Only finite phase reports return on refusal; no failed capture is promoted as
usable screen data. UI consent, Telegram and a production consumer are **not
executed**. True symlink and physical non-C are **not executed**.

Separately, **20/20 executed cancellations at helper ready**, output empty, with
**zero globally matching helpers in every audit**. This audit runs after the full
matrix with no other diagnostic reader concurrent, and checks exact fixed encoded
helper source, not a process-name-only count. A final separate audit covers both exact LF/CRLF encodings and finds zero
matching readers left from the failed series. Cancellation at every UIA phase is not proved.

## Simulated tests and default suite

Test-first on main: **1 passed / 5 failed / 0 skipped**. With readiness instrumentation
but the original watchdog restored: **3/3/0**, isolating budget failures from parser
changes. Final budget/parser files: **11/0/0**, repeated **20/20** with fake timers
and mocked subprocesses; no native helper starts in Vitest. Tests cover six-second
startup, five-second work refusal, startup ceiling, close after completed work,
cancellation and reversed clocks. The explicit native runners require
`ATOMIC_AGENT_REQUIRE_WINDOWS_UIA=1`; no existing test is disabled or quarantined.

The native helper is test-only. Read-only default-off consent/identity/sensitivity
requirements remain the [contract](../plans/windows-screen-read-contract.md).
The owner closed this Windows item after this final attempt; there is no automatic
reopening task and no remaining-night estimate for it. macOS remains deferred.
