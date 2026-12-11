# Windows UIA diagnostic attempt — night 17

Status: current
Owner: docs/reviews/

Measurements: 11–12 December 2026, Europe/Rome. Base main 9fb46d0404.
This proposal is **doc/test only**. No production reader, option, catalog,
grammar, prefix, screenshot, input or replay behavior changes. Timeout stays 5 s.

## Native distribution

The withdrawn prototype comes from the preserved night-16 patch, SHA-256
92b0ecf4fb4b90a34f66f74df06183a6df3990d72ffb9f50dd371cb5e0e53c3a.
Only its fixed PowerShell reader and own inert WinForms fixture are retained here
as explicit test scripts. Diagnostics contain finite phases/reasons, elapsed time,
exit code and byte counts, never UI names/values or native identities. An extra
window lookup instruments readiness; instrumentation overhead is not a correction.
Unknown stderr is discarded/refused, never forwarded.

| Complete series, executed on Windows | Acquisitions | Successful consents | Cancellation + residual audits |
|---|---:|---:|---:|
| 1 | 20/20 | 20 | 20 |
| 2 | 20/20 | 20 | 20 |
| 3 | 19/20 | 19 | 19 |

Thus **59/60**, not the required 60/60. Real OS acquisitions use **simulated
explicit answers through the real ApprovalGate**; no human UI consent is claimed.
Successful rows verify ordinary readability, sentinel absence in raw captures,
approvals, sidecar payload, registry trace/result and the real inert scenario
store, and zero remaining matching helper children. Paths rotate through nested
spaces/Unicode, junction, native 8.3 and a logical non-C subst drive. Failure before
consent is not counted as an acquisition, consent or successful residual audit.

An earlier exploratory series was stopped at attempt 10 (9 successful). Its second
identity helper exited 1 in 840 ms without emitting a phase. It is preserved
separately, not combined with or substituted for the complete series.
In complete series 3, attempt 8, the identity script emitted exit success at 1623 ms;
the parent first observed a diagnostic at 3227 ms and close at 12408 ms, code 0,
after its watchdog had refused. That refusal remains a failure. Later diagnostics
separately timestamp stdout-end, process-exit, close, timeout and cancellation.

## Hypotheses, one variable at a time

| Hypothesis | Experiment and kind | Outcome |
|---|---|---|
| Cold PowerShell/.NET exceeds 5 s | Executed: fresh process for every identity/capture, host first-phase versus script clock | New failures have different signatures: early code 1 without a phase, and watchdog/late-close with script success. Startup/closure scheduling remains unresolved; no warming or timeout change is justified. The old repetition 20 has no phase telemetry. |
| Focus/window not ready | Executed: construct own window while withholding Show/message pump, then release the same window | Hidden/not pumping: 5 s watchdog, no ordinary field; same shown window: readable. This demonstrates a readiness hazard, not the cause of the old shown-fixture failure. Another own form was asked to activate and the chosen root remained readable; actual foreground ownership was not attested, so focus is not excluded. |
| Recycled handle changes identity | Executed: mismatched own process/window rejected; simulated identity races remain in main's contract tests | Identity mismatch is detected. Actual HWND recycling was not executed and cannot be inferred from substitution. |
| Antivirus/helper scan | Executed read-only event-log availability/count probe, no event messages retained | Defender log enabled, 31 records; no events returned in the inspected preceding hour. No scan-to-helper attribution. Antivirus was not disabled or reconfigured; cause not found. |
| Cancellation race | Executed: 59 successful 100 ms cancellations with zero remaining matching helper children; separate immediate/startup/tree cancellations | All three phase-targeted cases refused as cancelled. The watchdog/close observation needs further attribution and is not relabeled a cancellation cause. |

The original night-16 repetition-20 cause is **not found**. No production correction
is proposed. [Compact evidence, per-attempt distribution and full-artifact digests](upstream-import-2026-12-12-night17-uia.json)
keep the exploratory refusal, complete failures and hypothesis experiments distinct.

## Reproduction and limits

`node --import tsx scripts/windows-uia-native-proof.mjs <evidence.json> <series> 20`
on Windows; run three complete series. The script collects every failed attempt,
returns nonzero if any fail, and cleans up only its own fixture/processes.
`node scripts/prove-windows-uia-hypotheses.mjs <evidence.json>` runs the explicit
readiness/identity/cancellation experiments. No other application's window is read.
`npx vitest run scripts/windows-uia-diagnostics.test.ts src/prompt` validates the
finite diagnostic parser, refusal semantics, environment filtering and stable pins.

Simulated: parser fixtures and main's retained Windows contract. Not executed:
actual HWND reuse, attributed antivirus scanning, real human approval UI, Telegram
end-to-end, physical non-C volume, true file symlink, native macOS. A junction or
subst drive is not the latter proof. No network-isolation assertion is made.
