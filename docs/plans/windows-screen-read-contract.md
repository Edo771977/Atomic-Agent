# Windows UIA read-only contract and native evidence

Status: current
Owner: docs/plans/

11 December 2026. This is the #1680 first Windows read contract, not an enabled
backend. The final proposal contains only this document, inert recorded data and
simulated tests. No production adapter, native helper, runtime option, tool,
screenshot, input, replay or recorder is supplied. Existing main behavior and
catalog/grammar/prefix bytes remain unchanged.

## Owner closure after the final attempt — 12 December 2026

#1680 Windows is **closed with the known limit by owner decision**: the final
native three-series matrix was **0/20, 0/20, 0/20**, below the required 60/60.
The production backend remains absent; this document is a contract, not an enabled
reader. [Phase measurements and test types](../reviews/upstream-import-2026-12-12-night18-uia.md)
separate helper ready, UIA work, exit and parent reception. Startup is separately
bounded at 15 s in the diagnostic script, UIA work stays 5 s, and exit/close has a
5 s diagnostic bound; no other existing timeout is increased. This separation did
not establish stability or attribute the historical failure. Twenty separate
native cancellations have zero matching readers in every global audit.

The older reopening criteria below are historical design requirements, **not an
authorized work queue**. Reopening requires a new owner decision. macOS is deferred
to a real macOS host. No Windows option, consumer, input or recorder is supplied.

## Why the native implementation is withheld

A serious prototype used built-in Windows PowerShell, UIAutomationClient,
UIAutomationTypes and System.Management, with a fixed encoded script, UTF-8 stdin,
no shell interpolation/download/compiler, a five-second/64KiB helper budget and
process-tree cancellation. It read only an own disposable WinForms fixture.
Earlier series passed twenty acquisitions with twenty simulated explicit approval
answers; successful runs covered spaces/Unicode, junctions, native 8.3 and a logical
non-C subst drive. Helpers were separately cancelled and checked with WMI for
matching remaining children of the test process.

The last complete native matrix was **19 successful acquisitions and one failure
at repetition 20**. Its test totals were 839 passed/1 failed/0 skipped. The helper
reported only the intentionally sanitized refused-or-cancelled error. The exact
helper phase/cause was not attributed. The prototype therefore does not meet the
required stable twenty-round acceptance criterion. No timeout or assertion was
relaxed and the failed repetition was not omitted. The final code proposal was
withdrawn in favor of the explicitly requested contract/test fallback.

Historical successful matrices (420/0/0, 640/0/0, 780/0/0), the full prototype suite
1128/0/1 and the final failed 839/1/0 are separate evidence, not proof of a stable
shipped Windows backend. The skipped case in the broad approval suite was the
existing POSIX pseudo-terminal persona test, not a new exclusion. No native result
is declared an identical failure on main: main has no Windows reader.

The local preserved prototype patch has SHA-256
92b0ecf4fb4b90a34f66f74df06183a6df3990d72ffb9f50dd371cb5e0e53c3a.
The original prototype is also retained in the PR's earlier commit history. It is
not part of the final production diff. No user's window or files were selected.

## Second diagnostic attempt, 11–12 December 2026

The [night 17 measurements](../reviews/upstream-import-2026-12-12-night17-uia.md)
retain three complete twenty-attempt series: **20/20, 20/20, 19/20**. The stricter
60/60 gate fails. No backend returns to production. The original repetition-20
cause is **not found**: its phase and exit telemetry were not preserved.

A new exploratory refusal occurred before the first script diagnostic (exit 1,
840 ms). The complete matrix separately observed a watchdog refusal even though
the identity helper emitted a successful exit phase: script time 1623 ms, parent
first diagnostic 3227 ms, parent close 12408 ms, code 0. This distinguishes a
parent deadline/close observation from a proved five-second .NET cold-start cause.
No timeout, assertion or antivirus setting changes. Host exit/stdout-end/close
timestamps are added for follow-up, not used to reinterpret a failed run as green.

The new criterion is three consecutive series of twenty successful acquisitions,
60 explicit one-shot consents, ordinary readability, no sentinel in actual sinks,
no residual helper, cancellation and Windows paths/aliases. A logical subst drive
is identified separately from a physical non-C volume. Actual HWND recycling,
attributed antivirus activity, physical non-C and a true file symlink remain
unproved. The diagnostic scripts are test-only, with no registration or runtime
consumer; default configuration and prefix bytes stay unchanged.

## Proposed host boundary

A future reader must remain host-only, default off and inert before all native
access. The host chooses one session/app/window generation and live PID/HWND;
scenario/model data cannot supply identity or consent. Linux's adapter remains
separate. macOS must clearly refuse the Windows backend and offer human retry.
Turning this proposed reader off must preserve catalog/grammar/prefix exactly.

Verify native process birth, executable, owner SID, desktop session and exact UIA
root ProcessId/NativeWindowHandle before consent, after consent and after reading.
Re-read the host selection too. An empty/unverifiable identity, changed PID/handle,
window recycling, protected app or permission failure refuses with a fresh human
selection/retry path. No unguarded fallback to screenshots, input or another window.
Same-account provider code remains untrusted; identity is not authentication
against a dishonest UIA provider. Cross-provider operations are not atomic.

Every acquisition needs screen_capture with askEveryLevel and one-shot semantics
at all five levels. Category grants, smart-low and earlier captures cannot answer
it; Deny remains binding until the normal fresh human-turn boundary. Reading is
not input permission. Parent replay masking and human-wait boundaries must be
composed through the existing central approval presentation API. Workdir, preview,
reason, derived fields, pending payload, denial keys and ledger are masked for
presentation while policy and execution keep the real target. No session-wide
mask or authority is minted. No frozen persona broker/consumer is added.

## Proposed UIA projection

Traverse only the selected root. Inspect IsPassword and owning process before
Name, ValuePattern or descendants. Omit a password element/subtree entirely.
Recognized sensitive Name/AutomationId labels include password/passphrase, secret,
token, API/access/private key, one-time code, card number, CVC/CVV and PIN; omit
those elements before reading their values. Foreign-process descendants are not
content authority. An unknown provider may require the human rather than a guess.

Whole names/values use the shared secret detector and known runtime secrets before
projection/truncation. Preserve the existing #548 limits: five-second helper,
64KiB transport/envelope, 2,000 visited nodes, 200 returned elements and depth 14.
Omit oversize values whole; discard whole rows to fit the envelope and mark
incomplete output. Actions are empty. Returned observations are immutable/untrusted
and do not enter scenario storage, history or durable memory automatically.
Ordinary text, Unicode, nested project paths, spaces and aliases must stay usable.

A helper must use only installed dependencies, fixed code and separately encoded
literal data. It must not inherit agent credentials or forward stderr/native
exception details. Cancellation/timeout must terminate owned helpers and settle;
a failed kill must not leave an orphan or a permanent lock. The prototype's
instability must be attributed before choosing another helper mechanism.

## Tests retained and reopening criteria

screen-windows-contract.test.ts is a **simulated executable specification** inside
a test file only. It has no native defaults and requires fixture identity/capture
callbacks. It exercises real ApprovalGate/presentation and the existing pure
snapshot parser with inert fake UIA trees and one recorded own-window projection.
Its success does not enable UIA or certify Windows/macOS. The recording contains
only the disposable fixture, no live PID/HWND, password or user application data.

The model tests cover gate inertness, five-level one-shot, Deny/smart-low, owner
and native-identity changes, malformed/oversize data, cancellation, credential
masking including workdir/parent presentation, password-name/sensitive-value
getters that throw if read, foreign descendants and #548 bounds. Positive ordinary
captures accompany refusals. The single test file is included whole in the native
Windows CI gate. There is no new skipped or quarantined test in the final proposal.

Before production code returns, write a native test that identifies which phase
failed, preserves sanitized failure diagnostics and runs a real ordinary WinForms
or WPF app with an IsPassword sentinel. Twenty consecutive captures must yield
20 consents, ordinary field readability, zero sentinel in raw capture, approvals,
sidecar payload, trace, result and store, and zero remaining owned helper processes.
Repeat cancellation too. Cover spaces/Unicode, internal links, Windows 8.3 and a
real non-C volume where available; logical subst is declared separately. A true
file symlink was unavailable here with EPERM; a junction is not called the same
proof. Keep the five-second budget and all existing refusal/positive assertions.

Input, recorder and Windows screen replay remain separate future work. Their
contract is proposed independently; no read approval authorizes those actions.
