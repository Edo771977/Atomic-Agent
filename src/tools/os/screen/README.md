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

## Host-only Linux default action

`createLinuxScreenControl` has a separate `enabled: true` host opt-in, independent
of read access. Default-off is inert; no model tool, runtime consumer, recorder,
replay action, configuration/catalog/grammar/prefix or capability constant changes.
It supports only one visible, enabled ordinary AT-SPI push button whose sole
default action is exactly `click`. The host selects the process/window; a bounded
semantic path, role and already masked name select the element.

Each action requires explicit one-shot `screen_control` at every level. Category
grants and smart-low cannot answer it; Deny remains binding. The host rechecks
process birth/owner/executable, selected window, element object identity, role,
label, sensitivity and enabled state after consent. The fixed isolated Python
helper repeats native process/object checks just before its sole `do_action(0)`.
It reads no field values. Password roles and sensitive labels require the human;
unsupported controls, browsers and terminal executables have the same manual
recovery path. No text, key, coordinates or automatic retry is supported.

Results contain only semantic selector metadata and completed/uncertain status;
no native IDs, process fingerprints, raw names, snapshots or automatic store write.
Cancellation/provider failure after invocation yields uncertain completion, never
a retry. Same-account providers can lie or change during an OS call: there is no
atomic cross-provider transaction or authentication of arbitrary provider code.

Native proof: `node --import tsx scripts/prove-linux-screen-control.mjs <evidence.json> 20`
in a dedicated GTK3/Xvfb/AT-SPI session. Explicit decisions are simulated through
the real gate; OS clicks, counters, Deny/cancel/replaced window/password/stale IDs
are executed against only the owned inert fixture.

## Windows UIA remains a contract, not a backend

The [Windows read contract](../../../../docs/plans/windows-screen-read-contract.md)
records an unstable own-WinForms prototype and the contract/test-only fallback.
The last native series ended 19/20; no Windows production adapter/helper is shipped.
screen-windows-contract.test.ts is simulated, has no native defaults and changes
no runtime/config/catalog/grammar/prefix. macOS UIA is not enabled. The recorded
fixture contains only our disposable application; passing its replay is not native
accessibility proof. The [night 17 measurements](../../../../docs/reviews/upstream-import-2026-12-12-night17-uia.md)
record the second diagnostic attempt: three complete series yielded 20/20,
20/20 and 19/20, failing the new 60/60 gate. Only explicit test scripts and inert
own-window fixtures are added; no Windows reader is enabled. The original
repetition-20 cause remains unattributed.

Post-click identity/selection failures leave completion uncertain even if the native
action returned true. Completion becomes completed only after those checks pass;
no automatic retry occurs. Sensitivity matching first applies NFKD, removes
Unicode marks and format characters plus default-ignorables, then applies NFKC,
lowercase and a finite Cyrillic/Greek/small-cap/dotless-i confusable map. JavaScript
uses Default_Ignorable_Code_Point; Python supplements mark/format removal with
explicit ranges for grapheme joiners, Hangul fillers, variation selectors and the
other documented default-ignorables. Language terms use that same normalized form
(including contrasena, losenord and the mark-stripped Japanese password label).
The language list is **not exhaustive** and this is not general confusable detection.
Original names/hashes still bind identity; shared terms and mapping feed both
sides. A shared refused/ordinary case table checks TypeScript against executed
Python with simulated GI. Ordinary buttons and word boundaries remain usable.

CJK password terms (simplified/traditional Chinese and mark-stripped Japanese)
match substrings after the same normalization on both sides; Latin terms keep
their word boundaries. The shared label fixture includes adjoining CJK text and
ordinary CJK buttons. New Python CJK parity checks require
`ATOMIC_AGENT_TEST_LINUX_CONTROL_HELPER=1`; GI/process identity are simulated,
even though Python itself runs. No Linux desktop proof is implied.
