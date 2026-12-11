# Screen contracts

Status: current
Owner: src/tools/os/screen/

Existing screen tools and platform restrictions are described in the [OS tools guide](../README.md#screen-control-macos). The #1680 first slice adds only `screen-element-contract.ts`: a bounded, versioned data snapshot tied to an exact session, app and window generation. Element paths have at most 14 indices, lists at most 200 elements and JSON at most 64 KiB. Frames permit negative multi-monitor coordinates; malformed fields are refused. Sensitive/password-role values are omitted. Returned data is immutable and untrusted; matching owner strings do not prove OS provenance or authorize any action.

An ordinary text value longer than 80 Unicode characters is projected as its first 77 characters plus `...`; it does not discard the snapshot. Controls, type/schema and total-input bounds still refuse malformed snapshots. Sensitive/password values remain omitted. The shared secret detector checks the complete original value before truncation; a detected token in an unmarked field is omitted entirely. Ordinary long prose, slash expressions, package names and web URLs remain visible within the same cap. No screen backend or execution capability is enabled.

`SCREEN_ELEMENTS_CAPABILITY` stays unavailable on every platform. There is no backend, permission probe, accessibility call, input synthesis, registration, cache, renderer or runtime consumer in this slice. Future actions require fresh OS ownership, protected-app, consent and scope checks; this contract cannot substitute for them. The scenario contract is proposed with it in the same PR.

Checks: `npx vitest run src/tools/os/screen src/prompt`; `npm run lint`; `npm run imports:check`; `npm run typecheck:tests`; `npm run docs:check`.

The joint #1680/#1691 sw3 host scenario store adds only canonical persisted data and content-specific trust. [Conformance](../../browser/scenario-store-screen-contract.test.ts) keeps both advertised capabilities false: no real screen backend, permission probe, replay or step execution is added.


Both names and values use the shared detector with `knownSecretsFromEnv()`, including
the agent's active environment credentials. A name keeps its masked text; if marker
expansion exceeds the name bound, the whole name becomes `[redacted:screen-name]`
rather than a cut marker or path. Values containing a detected secret remain omitted.
Ordinary names, slash expressions, package names, URLs and unmatched quotes stay visible.


## Inert Linux element backend (sw2 partial)

`createLinuxScreenAdapter` is a host-only read-only AT-SPI adapter, disabled unless
the caller passes `enabled: true`. It is not registered, does not change the runtime
or global configuration, and leaves advertised capabilities false. Windows and
Darwin return an explicit unsupported-backend error; the existing macOS tools remain
separate. No input synthesis, scenario replay, screenshot or durable memory is added.

An enabled capture requires a host-selected PID/window generation, same-UID native
process start/inode/executable identity around consent and capture, and fresh human
one-shot `screen_capture` consent at every approval level. A low smart reviewer cannot
answer it. Known password-manager/keyring executables refuse; ordinary executable
names are accepted. Returned names/values are untrusted and go through the shared
snapshot contract, whole-field masking with agent environment secrets, sensitive
value omission and the existing 80-character value projection.

The fixed Python GI helper uses `/usr/bin/python3 -I`, an allow-listed display/bus
environment without agent credentials, a 5-second process timeout and 64 KiB output
ceiling. It reads only the selected app's window through AT-SPI, visits at most 2,000
nodes, emits at most 200 elements and limits depth to 14. Password-role text is never
read. Oversized names or unsupported controls are omitted whole; oversized/control values are omitted, never cut
before masking. The result marks incomplete traversal. No action method is invoked.
The API references are [Accessible](https://docs.gtk.org/atspi2/class.Accessible.html)
and [Component extents](https://docs.gtk.org/atspi2/method.Component.get_extents.html).

`fixtures/linux-atspi-recording.json` was recorded from our minimal GTK3 fixture in
an isolated Xvfb/D-Bus session, not a user's desktop. Its credential-shaped strings
are explicitly inert. Contract and failure tests replay that recording (simulated);
separate native evidence runs the real helper against the own GTK application.
No desktop data is scanned while disabled, and capture returns data only to its
caller. Native process identity is not authentication against arbitrary same-account
code replacing the host or accessibility service; output never grants action authority.

The Linux helper omits complete values above 1024 characters/UTF-8 bytes before serialization, normalizes CRLF/newline/tab to spaces and budgets every encoded row against the entire 64 KiB envelope. Dropping a value or stopping at the aggregate bound sets truncated. It never clips a value mid-secret. An oversized transport envelope reports snapshot too large distinctly from missing AT-SPI/GI. Tests execute isolated Python with a simulated GI tree; that is not a native desktop acquisition.

The host-only scenario replay can opt into this adapter through `screenLinux.enabled`.
Its closed `{kind: "screen"}` step reads elements only, with fresh one-shot consent
and content-trust checks before every acquisition. It adds no input or screenshot
authority. See the [replay contract](../../browser/scenario-replay-screen.md).

## Host-only Windows UIA reader (first Windows slice)

`createWindowsScreenAdapter({enabled:true, approval, target})` is a separate host API
with the Linux adapter's one-shot read contract. Omitted/false is inert before any
native access. It is not registered, adds no config key/tool/grammar/prefix, does
not change SCREEN_ELEMENTS_CAPABILITY, and is not wired into scenario replay.
The existing replay's screenLinux option remains Linux-only; its central masking
boundary is unchanged. macOS refuses the Windows adapter clearly and asks the human
to use a supported host. No input, screenshot, recorder or durable observation is
added. Input/recorder design is a separate proposal.

The host supplies an exact session/app/window generation plus PID and native HWND.
The reader checks same Windows session and owner SID, process start time/executable,
and UIA root ProcessId/NativeWindowHandle before consent, after consent and after
capture. The helper independently verifies the same root around traversal. A changed
host selection or recycled identity refuses with an instruction to select the
ordinary window again. Known protected executable names refuse; this is not
authentication against arbitrary same-account code or a dishonest UIA provider.
Credential-bearing owner metadata and unverifiable identities refuse before native
capture or approval payloads; a fresh ordinary selection is accepted.

Every acquisition asks screen_capture with askEveryLevel and one-shot semantics.
Category grants, low smart review and prior reads do not answer it. Deny stays
binding for the turn. Password elements are skipped using IsPassword before their
Name, ValuePattern or children are requested. Sensitive names/AutomationId values
(password, token, card fields and similar) omit the entire element/subtree before
value reads. Other process descendants are omitted. Full names/values then pass
the shared parseScreenElementSnapshot detector with known environment secrets,
whole-field masking and bounds before output. Values with detected credentials
are omitted; ordinary text stays readable. Accessibility output is untrusted.

The fixed built-in Windows PowerShell helper loads only installed UIAutomationClient,
UIAutomationTypes and System.Management assemblies. There is no runtime download,
external compilation or helper binary cache. The executable is an absolute system
path; shell:false, a constant UTF-16 encoded script, UTF-8 stdin data and an explicit
system-module environment prevent target interpolation and credential inheritance.
No profile is loaded. Stdout is bounded at 64 KiB; stderr/native details are never
forwarded. Each invocation has a five-second budget and cancellation kills its
still-live process tree with taskkill /T /F; if taskkill itself fails, the fixed
child is terminated directly (the helper creates no child processes). No helper
is detached. The traversal visits at most 2,000 nodes, returns at most 200 elements
and limits depth to 14. Oversized values are omitted whole; aggregate rows are
removed whole to fit the envelope. Returned actions are empty.

Proof types are explicit: screen-windows-adapter tests and the replay of
fixtures/windows-uia-recording.json are simulated. The recording came only from
our own disposable WinForms fixture. screen-windows-uia-tree tests evaluate the
fixed projection body against a simulated UIA tree whose password-name and
sensitive-value getters throw if read. Process/argv/timeout tests are simulated.
screen-windows-native runs the real helper and own WinForms window on Windows,
with simulated explicit approval answers. It verifies an ordinary field, password
and sensitive-field sentinel omission from raw capture, approvals/sidecar payload,
private dispatch trace/result and scenario store. It separately cancels a real
helper and checks WMI for remaining matching children of the test process. This
does not certify a user's desktop application, Telegram delivery or an approval UI.

Run `npx vitest run src/tools/os/screen src/prompt` on Windows. The native test is
not executed on other hosts. Twenty repeated native acquisitions use
ATOMIC_AGENT_TEST_ITERATION=1 through 20 to alternate nested paths with spaces,
an internal junction, native 8.3 spelling and a logical non-C subst drive. This is
not a physical second-volume proof. Bounds inherited from #548 are shared, not
raised. Unknown permissions/providers and timeout leave a human retry path.
