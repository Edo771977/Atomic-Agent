# Local opt-in tools and host APIs

Status: current
Owner: docs/user/

This guide describes merged main at b0e84115a4, checked on 11 December 2026.
An open pull request does not enable a feature. Host APIs below require an embedding
application to supply its live approval, scope, cancellation and ownership dependencies.

| Feature | How it is enabled on main | Approval and platform limits |
|---|---|---|
| Read-only LSP, os.code.lsp | tools.lsp.enabled=true; default false. Restart to rebuild registration/catalog. | Isolated launch asks explicit one-shot trust_config for the resolved binary/project. Model-callable isolated lifecycle is Linux/Bubblewrap only; Windows/macOS refuse. |
| Linux accessibility elements | Host calls createLinuxScreenAdapter with enabled:true; absent/false is inert. No config key or model tool. | Linux AT-SPI/GI, session accessibility bus and host-selected process/window are required. Every capture asks human one-shot screen_capture at every level. No input or screenshot. |
| Scenario replay | Host constructs createScenarioReplay and explicitly calls run; no runtime switch, catalog entry or UI. | Content-specific trust plus each step's live scope/egress/approval. Browser steps require agent-owned Chromium. The host can opt into Linux read-only screen steps with screenLinux.enabled; each capture asks again. |
| Local app tools | tools.apps.enabled=true; default false. Restart. Registers app.list/read/create/update/delete. | Requires notes memory enabled and non-incognito state; reads keep scope/protected-input checks, mutations keep write/Trash funnel. Fusion workers and unreviewed runtime continuations do not receive app tools. Restrictive headless allowlists require exact names. |
| Local app preview | Sidecar app_open for the owning active session, after app enable/restart. | Explicit one-shot trust_config for opening; only Linux Chromium in verified Bubblewrap network isolation, CDP pipe, restrictive CSP, no runtime bridge. Windows/macOS and unverifiable isolation refuse with a human retry path. |

For example, the persisted choices are:

```json
{"tools":{"lsp":{"enabled":true},"apps":{"enabled":true}}}
```

Disabled apps preserve the filtered catalog, grammar and prefix bytes. The preview
is a bounded JPEG (1280×720, at most 512 KiB before base64), not an interactive app
or an HTML response. Storage approval does not authorize renderer execution.
Opening rechecks ownership, cancellation and approved content after the decision.
A category grant or smart-low result cannot reverse a human Deny in the same turn.

The LSP tool offers bounded read-only definition, references, hover and diagnostics.
It excludes Fusion workers and unreviewed runtime continuations. A restrictive
headless allowlist must name os.code.lsp exactly; os.* and os.code.* do not enable it.
Interactive reviewed TUI submissions retain ordinary policy admission.

Linux TypeScript uses the chosen read-only root and exact resolved server, Node,
TypeScript and library paths; it has no general toolchain-parent mount or open-read
fallback. Siblings and hoisted user packages remain unavailable. A missing dependency
may require a self-contained project. Server shims resolve to a real script; the
host can set ATOMIC_AGENT_LSP_TYPESCRIPT_SCRIPT. If resolution fails, the isolated
model tool refuses. Legacy after-edit diagnostics preserve their separate warning
and unsandboxed fallback; they do not establish confidentiality. Python keeps its
existing interpreter/import limits, and Windows/macOS legacy server reads still
lack this OS boundary. URI filtering and masking do not prove text provenance.
Keep those diagnostics off when that confidentiality boundary is required.

Scenario parameters have no saved defaults and are requested at each use. Secret
parameters enter the replay's central masking scope, including approvals and their
projections. Trust changes with saved content. Browser replay uses a temporary
logged-out context and excludes uploads, downloads and screenshots. Linux screen
steps read elements only; they do not record captures or create durable memory.
On this main revision, even a screen-only replay still checks browser ownership
and userProfile; the small correction is proposed in PR #566.

The Linux element adapter omits sensitive/password values, masks complete names and
values, and enforces a 5-second helper budget, 64 KiB envelope, 2,000 visited nodes,
200 returned elements and depth 14. It is separate from the older macOS screenshot/
input tools; those are not a Linux backend. Their defaults remain unchanged.
Windows UIA remains unimplemented: PR #570 contains only its contract and simulated
tests after an unstable native attempt; it supplies no production reader, replay
or input backend. Input/recorder is design-only in #569.

Implementation contracts: [LSP](../../src/tools/os/fs/lsp/README.md),
[screen adapter](../../src/tools/os/screen/README.md),
[scenario replay](../../src/tools/browser/README.md),
[app storage](../../src/tools/app/README.md).
