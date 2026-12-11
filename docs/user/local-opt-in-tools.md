# Local opt-in tools and host APIs

Status: current
Owner: docs/user/

This guide describes merged `main` at `a7252b93a7`, checked on 10 December 2026.
An open pull request does not enable a feature. Host APIs below require an embedding
application to supply its live approval, scope, cancellation and ownership dependencies.

| Feature | How it is enabled on main | Approval and platform limits |
|---|---|---|
| Read-only LSP tool, `os.code.lsp` | Set `tools.lsp.enabled` to `true`; default `false`. Restart the runtime to rebuild its registration/catalog. | Every isolated server launch asks for explicit one-shot `trust_config` consent to the resolved binary and project. The isolated lifecycle currently runs only on Linux with Bubblewrap; Windows/macOS refuse it. |
| Linux accessibility element adapter | Host code calls `createLinuxScreenAdapter({enabled:true, ...})`; omitted/false stays inert. There is no `config.json` key or model tool for it. | Linux AT-SPI/GI, a session accessibility bus and a host-selected window/process identity are required. Every snapshot asks human one-shot `screen_capture` consent at every approval level. Windows/macOS return unsupported. No input or screenshot is produced. |
| Scenario browser replay | Host code constructs `createScenarioReplay` with the required live dependencies and explicitly calls `run`. There is no runtime switch, catalog entry or UI. | The scenario needs content-specific human trust. Every browser action keeps its existing scope, egress and approval checks. Agent-owned Chromium only; Windows/Linux browser execution has been measured, native macOS evidence is missing. Screen steps are unavailable on this main revision. |
| Local app list/read and mutations | Only `createAppReader`/`createAppWriter` host APIs are present. There is no `tools.apps.enabled` key, `app.*` model catalog or app opening UI. | Reads need live read/input checks; mutations use the filesystem approval funnel, and uncertain recovery asks human one-shot `trust_config`. Storage contracts cover Windows/Linux native aliases; this does not certify rendering on either platform. |
| App renderer | The host-only `openAppRenderer` API is merged; there is no app opening UI or catalog option on this main revision. | Linux only: native Chromium inside verified Bubblewrap network isolation, CDP pipe, restrictive CSP, no runtime bridge. Windows/macOS and unverifiable isolation refuse. A storage approval does not authorize execution; the embedding host must supply explicit opening consent. |

For example, the persisted LSP choice is:

```json
{"tools":{"lsp":{"enabled":true}}}
```

The LSP tool offers bounded read-only definition, references, hover and diagnostics.
It excludes Fusion workers and unreviewed runtime continuations. A restrictive headless
allowlist must name `os.code.lsp` exactly: `os.*` and `os.code.*` do not enable it.
An interactive reviewed TUI submission retains its ordinary policy admission.
None of these choices answers an approval or resets a human Deny in the same turn.

LSP confidentiality remains limited on this main revision, including Linux:
the general server sandbox policy can expose system/toolchain directories, siblings
or hoisted dependencies. A type literal may appear in hover/diagnostics without an
outside path. URI filtering and masking do not prove where that text came from.
Keep LSP and after-edit diagnostics off when that confidentiality boundary is required.
The legacy after-edit launcher has separate limits on Windows/macOS; it does not
make the isolated model tool available there.

Scenario parameters have no saved defaults and are requested at each use. Secret
parameters pass the replay's local masking scope, including approval presentations.
Trust changes when the saved content changes. Replay uses a temporary logged-out
browser context and excludes uploads, downloads and screenshots. It does not record
screen data or create durable memory from a capture.

The Linux element adapter omits sensitive/password values, masks complete names and
values before projection, and enforces a 5-second helper budget, 64 KiB envelope,
2,000 visited nodes, 200 returned elements and depth 14. It is separate from the
older macOS `tools.screen.enabled` screenshot/input tools. Those older tools are
not a Linux backend; their pointing-only defaults remain unchanged.

Implementation contracts: [LSP](../../src/tools/os/fs/lsp/README.md),
[screen adapter](../../src/tools/os/screen/README.md),
[scenario replay](../../src/tools/browser/README.md),
[app storage](../../src/tools/app/README.md).
