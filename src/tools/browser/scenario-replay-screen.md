# Host-only Linux screen replay

Status: current
Owner: src/tools/browser/

`createScenarioReplay({screenLinux: {enabled: true, target, ...}, ...})` additionally
accepts the closed data step `{kind: "screen"}`. This reads the current host-selected
Linux AT-SPI window through `createLinuxScreenAdapter`; it performs no mouse/keyboard
input and captures no image. A scenario cannot supply PID, app, window or consent.
The host option defaults off. Disabled or non-Linux use refuses before desktop or
browser startup. Only a nonempty sequence of screen steps skips Chromium.
An empty scenario counts as a browser scenario and requires the agent-owned
browser, just like mixed and browser-only scenarios.
A browser `check` step cannot be combined with any `screen` step.
Replay refuses that combination before starting either backend.
Screen-only content still needs trust, the Linux host gate and per-capture consent. No runtime config
key, tool catalog entry, grammar, prefix, recorder or UI is added.

Every acquisition requires an explicit one-shot `screen_capture` decision at every
approval level. Session grants and a low smart reviewer cannot answer it. The same
runtime dispatch/turn filter and read boundary apply; the private invocation is
`screen.elements`. Trust is rechecked after approval before AT-SPI and again after
capture: any scenario edit needs fresh content trust. Process/window ownership and
the adapter's helper/snapshot limits remain enforced.

Names and values pass the existing whole-field secret rules and replay's central
approval masking scope. Only bounded untrusted text returns; if the last step is
screen, it returns that snapshot, otherwise the final browser ARIA view. No image,
snapshot or parameter is saved in the scenario store or durable memory.

Fixture tests are simulated (`scenario-replay-screen.test.ts`); the standalone
[GTK/Xvfb/AT-SPI probe](../../../docs/reviews/upstream-import-2026-12-10-screen-replay-probe.mjs)
executes a real own window, with simulated explicit approval answers. Run it on Linux
with `dbus-run-session -- xvfb-run -a node --import tsx docs/reviews/upstream-import-2026-12-10-screen-replay-probe.mjs`.
