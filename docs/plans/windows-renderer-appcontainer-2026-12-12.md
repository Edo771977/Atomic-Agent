# Windows AppContainer renderer feasibility

Status: current
Owner: docs/plans/

**Executed**, 12 December 2026, real Windows, unelevated, main `31e4c9322e`.
A1's installed-Node/direct-read controls succeeded before this study was started.
No production renderer, setting, broker or consumer is added.

## Direct native Chromium experiment

Installed Google Chrome `C:\Program Files\Google\Chrome\Application\chrome.exe`
is launched directly by CreateProcessW into a fresh AppContainer with **zero
capabilities**: neither internetClient nor privateNetworkClientAndServer is added.
TokenIsAppContainer and TokenCapabilities are queried while suspended. A
kill-on-close job is assigned before resume and its active process count queried
after termination. Only fresh fixture/output directories receive the profile SID's
RX/Modify ACEs; output alone receives low integrity. System/browser ACLs are not
modified, and personal browser profiles are never selected.

The local HTML has ordinary visible text, an image and a fetch to a local spy.
Chromium receives --headless=new, --no-sandbox, a disposable --user-data-dir,
--screenshot=<owned-output>/page.jpg, --timeout=8000 and
--virtual-time-budget=2000. The installed browser itself writes JPEG; no external
conversion is used. Chromium's [format-selection source](https://chromium.googlesource.com/chromium/src.git/+/main/components/headless/command_handler/headless_command_handler.cc)
maps .jpg to JPEG. The experiment checks SOI/EOI and a length over 100 bytes;
it does not claim a visual pixel/content comparison. --no-sandbox makes the outer
AppContainer the boundary being investigated, not a proposed production flag.
The native process bound remains 10 seconds; no timeout was loosened to pass.

| Twenty direct rounds per mode | Unconfined positive control | AppContainer |
|---|---:|---:|
| Native spawn accepted | 20 | 20 |
| Valid JPEG / complete exit 0 | 20 / 20 | **0 / 0** |
| Spy TCP / HTTP per round | 2 / 2 | 0 / 0 |
| Exit code | 0 | **0x80000003**, 20/20 |
| Zero active job processes / deleted profile | 20 / 20 | 20 / 20 |
| Owned root RX addition removed byte-identically | 20 | 20 |

[Every direct attempt](windows-renderer-appcontainer-2026-12-12.json).
**Not practicable with this tested launch**: the confined browser never produces
JPEG. Zero TCP/HTTP is not a successful network isolation result when rendering
fails. The exit code is observed; no crash/loader/IPC cause is attributed.
The spy is loopback-only (127.0.0.1); LAN/Internet, DNS, IPv6 and alternate
transports are **not executed**, and loopback results cannot certify them.

## Exploratory Node chain

A separate real Node→Chromium/CDP chain was also **executed** twenty times in each
mode: unconfined controls render JPEG and reach the spy 20/20; confined root probes
hit the 10-second bound with no complete result 20/20. Token attestation succeeds,
zero active job processes and profile deletion succeed on every round. This cannot
establish that Chromium was reached inside that chain. No server text is retained.
[Every exploratory attempt](windows-renderer-node-chain-2026-12-12.json).
The discarded Node-chain harness is not shipped; the direct native reproduction
below is the authoritative browser experiment.

## Reproduction and decision

```powershell
$env:ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER='1'
node scripts/prove-windows-renderer-direct.mjs C:\scratch\fresh-renderer.json "C:\Program Files\Google\Chrome\Application\chrome.exe"
```

[Runner](../../scripts/prove-windows-renderer-direct.mjs),
[per-round native invocation](../../scripts/prove-windows-renderer-direct-round.ps1),
[Win32 test fixture](../../scripts/test-fixtures/windows-renderer-study.cs).
All native entry points refuse without the explicit variable. Default assessment
tests are **simulated** and require JPEG and a reachable positive spy in every
round; missing output or a failed control never counts as confinement.

Recommendation: **continue** #2047 Windows feasibility, 2–4 nights estimated
for crash attribution, a working native launch and then broader network controls,
after the #1905 child-launch investigation. Do not mark the renderer implemented
or close its confidentiality requirement as satisfied. Production integration,
full network matrix and backend lifecycle are **not executed**. Closing with this
limit is an owner option; the current result establishes only the tested failure.

## Owner decision (13 December 2026)

**The #2047 Windows renderer is closed with the documented limit**: `app_open`
keeps refusing on Windows. The confined render produced 0/20 JPEGs and the #1905
AppContainer backend it would reuse does not exist. Reopen only after #1905
Windows reopens and a confined render succeeds with a positive network control.
