# Session selection and rail layout

Status: current
Owner: src/tui/session-rail/

Read the inherited [TUI instructions](../AGENTS.md) and [interface contract](../docs/interface.md).

## Ownership and entry points

[session-picker.tsx](session-picker.tsx), [session-delete-modal.tsx](session-delete-modal.tsx), [session-rail-row.tsx](session-rail-row.tsx) and [pin-session-button.tsx](pin-session-button.tsx) own session-specific presentation. Local ordering/pinning, drag reducer, key handlers and layout persistence live here.

[SessionRailOrchestrator](session-rail-orchestrator.ts) remembers the emitted list and uses an injected layout store/entry loader; config persistence is in persist-session-rail.ts. [ChatOrchestrator](../chat-orchestrator.ts) owns actual session switching/deletion/replay and coordinates detached turns/approvals. [Sidebar](../components/sidebar.tsx) composes rail, navigation and tasks. Picker/delete state and submit/modal precedence remain in [TuiState](../tui-state.ts), [global keys](../app-key-bindings.ts), [submit](../submit-handler.ts) and [TuiApp](../tui-app.tsx).

[chat-folders.ts](chat-folders.ts) reads the desktop's chat folders (`<stateDir>/chat-folders.json`, ATO-1034) read-only; the orchestrator groups the arranged rail by them (pinned block, folders, unfiled rest) and the picker draws folder headers (ATO-1180). Folders are edited in the desktop only.

Preserve anchored deletion target, pinned sessions missing from recent results, displayed-order move semantics, cancellation and reattachment. Rail layout does not become owner of session-store resources.

[session-search.ts](session-search.ts) is the picker's history search (ATO-1153): with the picker open, text typed after the draft it opened over (`sessionPickerDraft`) narrows the list by title or message text (`SessionStore.listChatLines`, capped and cached per session). The picker, ↓ and Enter all read `visiblePickerSessions`, so the cursor indexes the same rows; Esc and a switch put the draft back. The matcher sits behind one `SessionPickerSearch` function; `createIndexedSessionPickerSearch` (ATO-1510) keeps its matches first and adds the sessions the store's FTS5 index (`SessionStore.searchTranscripts`) finds past the loaded pages, and falls back to the loaded list when the index cannot answer. [session-search-index.ts](session-search-index.ts) (ATO-1659) is what the TUI wires: the first query on a list builds the index in the background, with a cooperative 16 ms budget per tick (FTS5 sync one session at a time via `SessionStore.syncTranscriptIndex`, then each loaded session's text), and later queries only read (`SessionStore.matchTranscripts`, text in memory). A new list (picker reopened, a chat made, deleted, renamed or touched, a page loaded) is a new build that keeps unchanged texts; while it runs the picker shows its loading line.

## Checks and limits

Local store notifications carry the changed session ID. The picker immediately reclassifies that ID, removes its old text/hits, and schedules only that session's refresh; unrelated rows and cached matches survive and the ready flag stays set. Per-query FTS refreshes are restricted to changed IDs. Unknown-ID notifications, store close and external `data_version` changes still invalidate the full build. A local checkpoint or channel write does not restart an in-flight cold build.

Each construction tick checks a monotonic clock and stops between sessions after 16 ms. FTS sync runs one session at a time, retaining the 500-session backfill budget for the same loaded list across external-revision restarts (plus a follow-up sync for a new revision); eligibility and text preparation share the same time-bound rule. A single session can run past the budget, but no next session starts after it is consumed.

W14.2 checks eligibility under the tick budget before retaining a title or requesting text. Text reads and lowercasing run at most eight sessions per tick; queries never read uncached transcripts or normalize their large bodies. The prepared text cache holds at most 400 sessions of 200,000 characters each; other loaded sessions use title/FTS matches. Query results are capped at 100 cached queries. This cache is memory-only; the existing SQLite FTS table remains the durable index for eligible current chat lines. Known local writes/deletes refresh only their session, including same-timestamp visibility changes; unknown changes/close discard the full cache. Other-connection revisions discard answers and admission results, retaining only a bounded, inaccessible text snapshot until every entry is reclassified and its live updatedAt stamp is checked. Eligibility runs under the time budget rather than a fixed row count, and cached text reuse consumes no transcript-read slot; continuous external writes therefore accumulate preparation progress instead of rereading unchanged text. TUI teardown disposes its subscription. A stale list cannot restore cached titles or snippets from excluded chats.

`npx vitest run src/tui/session-rail/ src/tui/chat-orchestrator-switch.test.ts src/tui/chat-orchestrator-rail-refresh.test.ts src/tui/components/sidebar.test.tsx`. Picker rendering tests moved here; global switching/focus/composition tests remain at their owners. Run `npm run lint`, `npm run typecheck:tests` and `npm run imports:check` after changing interfaces; `npm run docs:check` for navigation.
