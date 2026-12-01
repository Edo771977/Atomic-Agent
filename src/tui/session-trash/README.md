# Chats in Trash

Status: current
Owner: src/tui/session-trash/

Read the inherited [TUI instructions](../AGENTS.md) and [interface contract](../docs/interface.md).

## Ownership and entry points

A chat moved to Trash (the desktop's Delete, or `POST /api/sessions/{id}/trashed`; `metadata.trashed`, [session-trashed](../../session/session-trashed.ts)) is off the rail, the session picker and search (ATO-2474). [session-trash-command.ts](session-trash-command.ts) is the terminal's explicit way to list and restore eligible public chats: `/sessions --deleted` (or `--trash`) writes a numbered list, newest move first; `/sessions --restore <number or id>` accepts the current ordinal, full ID or unique prefix. Prefix uniqueness is checked beyond the displayed page. The precedent is Gemini CLI's `/chat list` and `/chat resume <tag>`.

The local operator lists the whole profile, like the rail. `SessionStore.listTrashed` ([session-trash-list](../../session/session-trash-list.ts)) filters private, hidden, withheld, internal, subagent, worker and incognito rows in SQL before previews and the 200-row limit; previews are capped at 200 characters. Scoped callers may pass a working directory, which also constrains restore lookup. Listing does not load transcripts.

Restore runs under the runtime turn controller and an immediate store transaction. `restoreSessionFromTrash` checks the selected birth, Trash-event timestamp and folder again before calling `setSessionTrashed`; missing/replaced, newly re-trashed, invisible or busy chats cannot be restored from an old selection. The issuing chat must remain active. Internal birth identity is not printed. A successful restore keeps the title, folder and recency, then [ChatOrchestrator](../chat-orchestrator.ts) refreshes the rail. Existing per-ID search invalidation and birth/tombstone guards remain in force.

## Checks and limits

`npx vitest run src/tui/session-trash src/session/session-trash-list.test.ts src/session/session-trash-list-boundaries.test.ts --maxWorkers=1`. The terminal does not automatically purge Trash. Delete in its rail remains a permanent deletion; the store's 30-day tombstone expiry is a separate policy, not a Trash-retention timer. See the [complete upstream reconciliation](../../../docs/reviews/w143a-trash-followup.md).
