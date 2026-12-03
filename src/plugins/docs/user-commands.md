# Review an own command in the terminal

Status: current
Owner: src/plugins/user-commands.ts

In an idle public chat, type `/own` to see the available command names. Type `/own NAME [args]` to preview one. Profile names also have an editor shortcut such as `/review`. Project names appear only when you explicitly ask for the inventory. Built-in commands and skills retain their names.

The terminal searches `<stateDir>/commands` first, then `.atomic-agent/commands` and `.claude/commands` in the session folder. A nested file such as `team/review.md` is named `team:review`. Linked command roots and linked entries are skipped. The inventory reads names only and considers at most 600 entries and 200 commands.

The preview shows the source key, the current text route (mode, primary provider/model and other fallback candidates, with a short fingerprint for known endpoints), the exact message and a confirmation code. The message includes the template with the typed arguments substituted and the selected local file excerpts as JSON strings. Supported references are plain workspace-relative `@path` and `@{path}`. Preview reads each complete regular file through one checked descriptor. Up to four referenced files of at most 4096 bytes each and 8192 bytes for the final message are supported. Restricted or credential-bearing inputs, unsupported paths and invisible formatting, ambiguous direction controls and malformed Unicode are refused. Shell syntax stays text. Tool approvals and read grants remain separate.

Type `/own confirm CODE` within two minutes to submit the displayed message. A new review replaces the pending one. The confirmation belongs to the current session, birth and canonical folder. It consumes the in-memory snapshot once. Editing a file after preview leaves that snapshot intact. A new preview reads the changed file. Confirmation and admission under the turn queue recheck the route and policy. A change to the mode, provider, model, eligible fallback list, current fallback or loaded text endpoint requires a new preview. Fusion and request-dependent routing have no single previewable primary here and are refused. The check applies to normal TUI turn admission; a later transport retry uses the runtime’s ordinary fallback handling. Busy, incognito and unidentified sessions cannot start a reviewed command.

A folder-level skill trust decision, including one made through the CLI or HTTP API, cannot confirm an own command. The source fingerprint identifies command text. Confirmation covers the complete rendered snapshot including referenced data. The command contributes no named paths to the read scope.
