# File mentions in the composer

Status: current
Owner: src/tui/file-mentions/

Typing `@` in the composer (at the start of the buffer or after a space) opens a palette of the working directory's files; the typed text after `@` filters it with fuzzysort. Up and Down move, Tab, Enter or Right complete the highlighted path, Esc closes the palette until the buffer changes.

- Legacy [file index](file-index.ts), no longer used by the production palette: `git ls-files` (tracked and untracked, `.gitignore` respected) inside a repository, otherwise a breadth-first walk that skips dependency and build folders. Capped at 20 000 paths and a 200 ms walk budget; one cached list per working directory, refreshed in the background after 15 s. Paths with whitespace are left out, since a mention ends at whitespace.
- [Palette state](use-file-mentions.ts) is composer-local React state, not reducer state. [Palette view](file-mention-palette.tsx) is drawn by TuiApp where the slash palette sits.
- Production palette and expansion use the [shared scoped service](../../mentions/README.md). The runtime owns a bounded 200-file palette with fresh protected inventories and expands input after acquiring its turn. The TUI has no raw expansion fallback; an embedder without the service gets no palette. Legacy expansion helpers remain for their existing library tests.
- [Block format](mention-block.ts): appended after the typed text. The chat bubble and input history show the typed text (plus one line per file in the bubble); the transcript keeps the full message the model saw.

Steered messages remain literal. Queued messages expand only when their owned runtime turn starts, preserving FIFO and current inventories.

Tests: [query](mention-query.test.ts), [block](mention-block.test.ts), [expansion](expand-mentions.test.ts), [index](file-index.test.ts), [ranking](rank-mention-files.test.ts), [palette](file-mention-palette.test.tsx).
