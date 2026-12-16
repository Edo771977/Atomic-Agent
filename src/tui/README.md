# Terminal interface

Status: current
Owner: src/tui/

`/scenario list|save|export|trust|replay` are human-only commands behind
`browser.scenarios.enabled` (default false). The owning session's runtime turn
service performs the operations. [scenario-private-input.tsx](scenario-private-input.tsx)
replaces the composer/panel view while a parameter is requested; only prompt
metadata crosses its subscription port. The answer stays in a local ref and is
cleared on confirmation/cancellation, never dispatched as an action or remembered
in composer history. Switching sessions, quitting or stopping cancels the
operation. The menu/palette expose the command only while enabled; when off,
a skill or plugin named `scenario` retains its name/alias. A deferred chat stays
in memory across commands with the same birth/trust; scenario commands neither
save nor delete a chat row. [Activation and example](../../docs/user/local-opt-in-tools.md#browser-scenarios-in-the-tui).

An active workspace-write approval may offer “workspace writes this turn”, using its mouse button or Ctrl+T. Both use the same decision path and only appear when the gate advertises `canTurn`; ordinary typing and other sessions' prompts retain their existing key rules. [Turn-grant contract](../approval/README.md#turn-only-workspace-write-grants).

This area owns terminal interface. Read [AGENTS.md](AGENTS.md) before changing it.

C3c keeps the dependent chat-export facts review (#1661) unavailable while its extraction/service prerequisites are deferred and the candidate approves every row by default. Existing import UI remains available. [Review](../../docs/reviews/c3c-tui-facts.md).

`/usage` retains the current-chat readout and adds the global local-history report on the submit path. Options match `atomic-agent usage` (`--tools`, `--projects`, `--sessions`, `--compare`, `--json`); reducers remain pure. The TUI host captures an opaque OS-bound usage context at startup and passes it only through host callbacks. Every open/refresh rechecks #351 OS provenance before history/config reads; missing, cloned, stale or indeterminate contexts and real tool children are denied. A one-shot consent never grants global usage access. Global history is operator-only and is never filtered after aggregation for a token or chat. See [the storage/privacy contract](../session/README.md).

The human-only audio and image text command `/media-text <file>` appears in menu, help
and completion when **tools.mediaText.enabled** is true. It uses the normal
turn cancellation and approval UI. For audio, `--lang it` selects one language for an installed whisper.cpp model. For images, an initial `--lang` selects
one to three installed codes for this request, e.g.
`/media-text --lang fra+eng "sub/fiche été.png"`. The parser preserves one
literal path after the codes. Use `./--lang` for the literal filename.
The language choice reaches the one-shot prompt and result. The menu prefills the composer with the
command. The masked transcript is shown in the current chat. The slash
namespace keeps attachment actions alongside transcription without a new
key binding. `/media-text attach` puts a filename/count label in the composer.
`/media-text detach` or Esc in the idle, empty composer discards it. The
attachment label shares the composer row with transient notices. Changing
chat, stopping or quitting
also drops it. The orchestrator holds the pending text in memory and emits
only the composer label. Sending consumes it as part of one user message.
[Activation](../../docs/user/local-opt-in-tools.md#trascrivere-un-file-audio).

## Entry points

- [tui-app.tsx](tui-app.tsx)
- [tui-state.ts](tui-state.ts)
- [agent-event-reducer.ts](agent-event-reducer.ts)
- [app-key-bindings.ts](app-key-bindings.ts)
- [chat-orchestrator.ts](chat-orchestrator.ts)
- [MCP feature](mcp/README.md)
- [Provider management](providers/README.md)
- [LLM and fallback panel](llm-panel/README.md)
- [LLM health](llm-health/README.md)
- [First-run onboarding](onboarding/README.md)
- [Local model management](local-models/README.md)
- [Memory browsing](memory/README.md)
- [Scheduled tasks](tasks/README.md)
- [Skills management](skills/README.md)
- [External-agent import](import/README.md)
- [Issue reporting](issue-report/README.md)
- [Uninstall confirmation](uninstall/README.md)
- [Update offer and progress](update/README.md)
- [Project folder trust prompt](project-trust/README.md)

- [Chat transcript and start page](chat/README.md)
- [Context readout and controls](context/README.md)
- [Coding stance and plan handoff](coding-mode/README.md)
- [Fusion project card](project/README.md)
- [Session selection and rail layout](session-rail/README.md)
- [Chats in Trash](session-trash/README.md)
- [File mentions in the composer](file-mentions/README.md)
- [Theme chooser](theme-picker/README.md)
- [Rewind picker](rewind/README.md)
- [Observation views](observe/README.md)
- [Privacy settings](privacy/README.md)
- [Integrations hub](integrations/README.md)
- [Telegram setup adapter](telegram/README.md)
- [Swarm management](swarm/README.md)
- [Plugins panel](plugins/README.md)
- [Brand badges](brand/README.md)
- [Terminal pet](pet/README.md)

B7a5 holds the start-pending marker across the TUI's backend checks, device selection and port clearance, through settled startup or cancellation. A thrown start also clears it. [Lifecycle evidence](../../docs/reviews/b7a5-start-marker.md).

## Ownership and dependencies

Feature views now live with their local state/input/orchestration/tests. Global TuiApp/state/actions/reducers/router/submit/layout remain composition points: moving every file into a feature would hide their cross-feature responsibility. ChatOrchestrator coordinates the whole TUI runtime/session lifecycle despite its historical name; runtime/domain owners retain resources.

[Shared primitives and shell composition](components/README.md) classifies every remaining production component. Generic editor/list/logo/formatting and theme remain independent of feature implementations; shell composition can join features. Privacy/integrations/swarm retain their existing local components/ directories without artificial flattening.

B7a4 keeps upstream #1576 deferred: no local-fallback question, answer file or HTTP route is added until operator consent cannot be forged with an inherited owner credential. Existing fallback policy and manual controls remain in force. [Review](../../docs/reviews/b7a4-local-last-resort.md).

## Task-specific reading

Read docs/interface.md for input/layout/orchestrator edits; the underlying domain AGENTS.md when changing its settings or operations.

## Validation

`npx vitest run src/tui`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

[Dependency ownership](../../docs/architecture/import-boundaries.md) locates the shared list/input primitives, provider adapter and onboarding/composer selectors extracted in stage 02. Shared provider persistence now belongs to config.

## Global approval and terminal infrastructure

[ApprovalModal](approval-modal.tsx) remains part of global approval composition: the same pending request can belong to foreground or detached work and takes precedence across features. [approval-preview-pages.ts](approval-preview-pages.ts) owns the modal's preview size and the `ctrl+z` full-command pages, offered only while the preview is cut. [Global keys](app-key-bindings.ts), [submit](submit-handler.ts), [TuiApp](tui-app.tsx) and runtime approvals own decisions/retargeting/focus; the view does not own grants. Existing approval-modal, approval-key-arbitration and approval-live-composer suites remain at the root.

Root terminal detection/restoration/output, turn/session attribution, provider-outage state, layout and cross-feature persistence adapters keep their existing owners. Local guides explicitly link those seams; this organization does not imply every root helper should become feature-local or that all type debt is resolved.

Context maintenance commands are `/compact` and `/compact show`. They use the common menu registry and runtime control inbox, including during a running turn. See [context compaction](../runtime/docs/compaction.md).

Compaction has a session-scoped live indicator: queued requests wait visibly for the current step, running summaries show a spinner, elapsed time and source token estimate, including between turns. The stop button cancels the operation; between turns Esc and Ctrl+C also cancel it, respecting overlay/selection precedence. Switching chats retains each chat's activity without mixing notices or changing agent turn status. [Live integration tests](context/compaction-live.test.tsx) exercise typed commands, queuing, completion, summary viewing and mouse cancellation against the real runtime with scripted model responses.

B7a2 adds /export [--force] [--confirm-incognito] [md|pdf|html|docx] [path]. Incognito requires the explicit --confirm-incognito flag on that invocation; the refusal explains that the file persists. Existing paths require --force. Content and default filenames use runtimeKnownSecrets, including config credentials. [Review](../../docs/reviews/b7a2-chat-pdf.md).

`/goal <criteria>` sets a goal on the open chat and starts working on it ([goal mode](../agent/goal/README.md)): criteria one per line or split by `;`, a `check: <cmd>` item is a shell check. `/goal check add <cmd>`, `/goal check clear`, `/goal status`, `/goal pause|resume|clear` act on it; parsing is [goal-command.ts](commands/goal-command.ts) and the decisions [goal-commands.ts](goal/goal-commands.ts). While the chat's goal is active every message runs goal rounds; the status bar shows `Goal: 3/5 criteria green · round 2/10` and each evaluation leaves a line in the chat.

`/enhance <text>` is opt-in prompt refinement: the draft goes straight back into the composer, the runtime runs one rewrite pass ([prompt-enhancer.ts](../runtime/prompt-enhancer.ts), its own `enhance:` fallback partition, output bound and 60 s deadline, aborted on shutdown), and the rewrite replaces the draft only if it was not edited meanwhile. Bare `/enhance` from the menu enhances the draft already in the composer; typed or picked from the palette it prints usage and clears only the command itself. Sending, Esc, switching or starting a session cancels a running pass. Nothing is sent; on failure the draft stays and a composer notice says why.

Fusion team pickers (issue #37, [fusion-team-picker.ts](fusion-team-picker.ts), [team rows](composer-switch/composer-switch-team-rows.ts)): with `llm.runMode.fusion.team`, the first submit of a fusion chat that has no director while several are usable returns the message to the composer and opens the `director` switch; `/director` and a bare `/worker` open the director and preferred-worker switches. A pick stamps the open chat's metadata (never the config) and is refused while a turn runs. One usable director is picked by the runtime, which says so in the chat.

`/btw <question>` asks a quick side question beside the main task ([side-question.ts](../runtime/side-question.ts), ATO-1152). The model gets a digest of the recent conversation, runs no tools, and answers once under its own `btw:` fallback partition, output bound and 90 s deadline. Nothing is written to the session: the question and the answer show as chat notices only, are gone after a restart, and never reach later turns. It works while a turn is running; switching, starting a session or quitting cancels it.

`/edit` (or `ctrl+g E`) opens the composer draft in `$VISUAL` / `$EDITOR` (Notepad on Windows when neither is set) and puts the saved text back in the composer; nothing is sent. `/edit <text>` starts from that text instead. The temp file lives in the OS temp dir and is removed afterwards. [editor/](editor/index.ts) runs the editor synchronously with the terminal inherited after releasing raw mode, mouse reporting, the kitty keyboard protocol and the alternate screen, and restores them on return; it is refused during a running turn because the whole process waits on the editor.

Export file writes share [the destination guard](../session/chat-export-file.ts): the actual state/trust inventories, configured skill roots and project instruction roots (.agents/.claude and recognized rule files) are refused in lexical and resolved forms. Ordinary workspace folders named Policies or skills are allowed. File links are refused. Ordinary writes use exclusive creation; `--force` replaces via an adjacent owner-only temporary file and rename. Export to a working folder outside agent state.

`/export` accepts `--force` and `--confirm-incognito` before or after the format and path. Quote paths that contain option-like words; an unknown unquoted option is refused before rendering or writing.

Export path words may not begin with any Unicode dash punctuation (category Pd, including ASCII hyphen) or the minus sign U+2212, including quoted words and a bare `--`; use an explicit `./` prefix for a literal such filename. Quotes must close. Removing flags joins the remaining path words with one space (`md my --force notes.md` writes `my notes.md`).

B7b3 keeps #1563's external-server model row deferred with its #1562 classification/probe prerequisite. Existing selectors remain available; this is not a claim that an external llama.cpp actually honors their requested model. [Review](../../docs/reviews/b7b3-external-llama.md).


`/tools` passes the app opt-in gate to the shared catalog filter: app entries are visible only with `tools.apps.enabled`, and absent/default/off still show the previous catalog.
