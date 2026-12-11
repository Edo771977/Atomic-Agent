# Screen input and recorder contract

Status: planned
Owner: docs/plans/

Design recorded on 11 December 2026 for #1691. This document authorizes no
implementation. It adds no toggle, tool, input backend, recorder or runtime
consumer. The existing read-only screen and scenario contracts remain unchanged.
The first implementation would target Linux AT-SPI and Windows UIA separately;
macOS input requires its own design and native evidence.

## Allowed actions and exclusions

A future host may propose one primary-button click on one freshly resolved,
enabled accessibility element; one bounded text insertion/replacement into a
plain editable field; or one named key action directed to that exact element.
Supported keys should initially be Tab, Shift+Tab, arrows, Home, End, Backspace,
Delete and Escape. Enter or Space on a button is a separate commit-like action,
with the same fresh approval as an explicit click. A key sequence is multiple
actions and cannot receive a batch approval. Text length is at most 2,000 Unicode
characters; ordinary slash expressions, URLs and Unicode must remain usable.

Excluded: raw screen coordinates, dragging, arbitrary mouse/key streams, global
shortcuts, window switching, shell/terminal command entry, clipboard read/write,
script execution, executable downloads, authentication/privilege dialogs,
password managers, payment or credential entry, screenshots and automatic
background capture. Ambiguous or uninspectable controls require the human.
Window labels, role text and suggested actions are untrusted observations, never
authority to broaden this list. Browser content continues through its own gates;
screen input must not become an alternative route around browser/domain policy.

## Approval for each action

Use the existing conceptual category screen_control for the future action, with
askEveryLevel and one-shot semantics. Every action asks a real human at all five
levels, even after a category grant, an existing rule, prior approval or a smart
reviewer's low score. A read's screen_capture consent grants no input. Taking a
fresh inspection still requires its own screen_capture consent. No session or
persistent grant is offered or consumed. Fan-out, unattended/runtime turns and
worker-origin requests do not create an alternate approval path.

The preview contains action kind, masked application/window label, masked
role/name, masked proposed text or its length, and a concise explanation of the
expected effect. It contains no old field value, secret, process credential,
whole desktop tree or screenshot. Full values are masked before truncation;
marker expansion never yields a cut secret. The replay's scoped central masker
also covers pending requests, sidecar/Telegram projections, smart-review input,
refusal keys, traces, history and errors. Opaque routing IDs stay opaque. Deny
remains binding for the same action in the turn; a fresh human-origin turn may
ask again. A runtime-origin continuation cannot clear Deny.

## Identity immediately before execution

Bind a proposal to the host-selected application, native process birth/owner,
window handle or AT-SPI window generation, and a unique accessibility element
identity/path. An index, saved label, pixel location or old snapshot alone is
insufficient. Immediately after approval and immediately before acting, verify
process/window identity, the element's owning process/window, current role,
sensitivity, enabled/editable state, focus assumptions and uniqueness again.
A changed app, recycled PID/handle, stale element, changed password flag or
ambiguous match invalidates the approval. Never silently relocate to a similarly
named control. Refreshing the read is another consented capture; the action then
needs a new preview and a new approval. Check again after completion before
reporting an observation as belonging to the original window.

AT-SPI/UIA providers are external sources and can lie or change concurrently;
identity checks do not authenticate arbitrary same-account provider code. No
implementation may claim an atomic cross-provider transaction. If an action
cannot be bound sufficiently to the chosen control, ask the human.

## Proposed password and secret rule

For the first input wave, the agent must not type a secret. IsPassword, AT-SPI
PASSWORD_TEXT, sensitive labels/IDs, detected credentials and parameters marked
secret all select manual human entry. Do not fetch a secret, put it in model
arguments or resolve it through a new broker. Stop before focus/input, explain
that the person must complete that field, and require a fresh inspection and
fresh approval before any later action. Never inspect the entered password to
verify success. Known-secret masking is a second barrier, not permission to read,
record or type it. A future host-only secret capability would need a separate
contract and explicit review; it is not part of this plan or frozen persona work.

## Recorder and scenario storage

Recording must be explicitly initiated and scoped by the host to one window and
one session, with consent for each retained semantic action. It must not install
global keyboard/mouse hooks, watch other apps, or record while the human completes
a sensitive step. Save only versioned semantic action kinds, bounded nonsensitive
role/name selectors, declared parameter names/sensitivity, ordering and content
hash. Retained metadata is untrusted data and carries no execution authority.
Store canonical data through the existing guarded scenario store; trust binds to
the exact content/session/store instance and is reacquired after edits or restart.

Never save raw UIA/AT-SPI snapshots, screenshots, coordinates, live element refs,
PIDs/handles/process births, passwords, typed secret values, parameter defaults,
clipboard contents, approval answers/grants or executable code. Do not store
arbitrary text typed by the human as a recording default: use an explicitly
reviewed nonsensitive literal or a parameter requested anew for each replay.
Runtime captures and action results must not automatically become durable memory.
A recorder preview is masked and reviewed before a guarded save; rejection leaves
existing user data intact. Replay re-resolves everything and reapproves every step.

## Cancellation and human exit

Cancellation before an action sends no input. During an OS call, stop further
actions, release owned handles/helpers and report completion as uncertain until a
fresh consented inspection. Never retry an uncertain click/type automatically.
No global input hooks, held keys, half-open helper or borrowed browser control may
remain. If a pressed modifier cannot be safely released within the owned action,
stop and ask the human; the native test must define the cleanup before enabling it.
The human may cancel, edit/retrust the scenario, finish a step manually or select a
new ordinary window. Unsupported permissions, missing accessibility, protected
apps and stale identity return that recovery path, never a permanent lock or an
unreviewed fallback to coordinates, shell commands or browser take-over.

## Native tests required before input code

All rows below are **not executed**: this PR is a design, with no action backend.
Each native test must first fail against the read-only base, then pass with its
implementation and repeat twenty times on both named platforms. Mock results do
not count as OS input evidence. Native fixtures are owned ordinary apps with
password and plain fields; never select the user's application.

| Contract / positive control | Linux AT-SPI fixture | Windows UIA fixture | Acceptance |
|---|---|---|---|
| Single click/plain text/named key | GTK app with semantic controls | WinForms or WPF app with semantic controls | Exact chosen control changes once after one approval; another ordinary control remains usable |
| Every-level one-shot and Deny | Real gate + native GTK actions | Real gate + native UIA actions | Two actions need two decisions at each level; category/rule/smart-low cannot answer; next human turn can recover |
| PID/window/element replacement | Recreate GTK window/control during approval | Recycle window/control, change handle/process birth | No input on changed target; fresh ordinary selection/approval succeeds |
| Sensitivity race and secret sentinel | Change PASSWORD_TEXT/label during approval | Change IsPassword/AutomationId during approval | No input or secret read; sentinel absent in preview/payload/refusal/trace/history/log/store; normal field accepted |
| Ambiguity, disabled/offscreen/focus | Duplicate labels, hidden widget | Duplicate names, disabled/hidden child | Ask human without coordinates; unique enabled ordinary control works |
| Paths/aliases/project scope | Nested paths, spaces, symlink, Unicode | Same plus 8.3 and a non-C drive | Correct owner/store/approval binding; no false refusal for ordinary project paths |
| Cancellation and uncertain completion | Blocked accessibility call and cancel | Blocked UIA provider and cancel | No later input/retry, no owned helper/hooks/keys left; manual recovery succeeds |
| Record/retrust/replay | Semantic fixture interaction | Semantic fixture interaction | Saved data has only allowed fields, no observations/secrets/grants; each replay action independently asks |
| Default configuration and confinement | Disabled host consumer | Disabled host consumer | Byte-identical catalog/grammar/prefix; unrelated app/process never read or changed |

Before enabling an implementation, add mutation results for each enforced
constraint, simulated provider failures, native action counters and sentinel scans
across every actual sink. No network-isolation assertion follows from this design;
any future zero-connection claim needs its own positive-control spy measurement.
