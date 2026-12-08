# Scope of the fork

Status: current
Owner: docs/user/

Atomic Agent is a local agent for work on the user’s files and projects: files, code, commands, Git/GitHub, web, MCP, and local or cloud models. General personal assistance falls outside this scope.

## Import criterion

An import serves work on the user’s files or projects and does not open new inbound channels or external execution without the security prerequisites.

## Deliberate exclusions

- **Browser take-over (#1679).** Human hand-back, restart/cancel and retained profile/tab/read scope need a separate design. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **File index (C4a; #1697 and the document-index part of #2080).** Protected inputs, secret admission and canonical chat scope remain prerequisites. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Guest channels (#1863).** Attested guest identity and isolated sessions without owner memory, secrets or grants remain prerequisites. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **IMAP/SMTP mail (B5a; #1702, #1719).** Mailbox monitoring creates a new inbound channel outside the project workspace. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Install-page attribution (#2259).** Analytics consent, opt-out, offline and incognito handling remain prerequisites. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Llama external servers (B7b3; #1562, #1563, external part of #1745, #1834).** Authenticated probes, egress/offline and peer/budget admission remain prerequisites. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **MCP sandbox (B6b; #1630 and MCP part of #1827).** Native sandbox evidence and protected process inventories remain prerequisites. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Quota telemetry (#1600).** Installed-quota telemetry is product instrumentation, not work on files or projects. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Subagent.run (C1e; #1733 and subagent parts of #1766/#1819).** Unknown cloud prices and active-child accounting remain prerequisites. Fusion adaptations remain present. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Telephony (B5c; #1704 and follow-ups).** Call approval, offline/child limits, credential scrubbing and costs remain prerequisites. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Upstream release gates (#1926).** Upstream's product release/gate policy is not a fork runtime feature. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **Usage analytics events (#2302, #2304, #2305, #2306).** Product instrumentation (error_category, model downloads, navigation ui_action, app_closed) outside the fork's scope. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
- **WhatsApp channel (#1672).** A general-assistance inbound channel with pairing, not tied to a local project. [Owner decision #475](https://github.com/Edo771977/Atomic-Agent/issues/475).
