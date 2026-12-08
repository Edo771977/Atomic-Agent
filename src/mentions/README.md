# Shared scoped mentions

Status: current
Owner: src/mentions/

[Parsing](mention-kinds.ts) remains pure. [Scoped expansion](scoped-mentions.ts) adapts upstream #2031 and the #2127/#2129/#2078/#2187 follow-ups to the fork. Files, ranges and bounded folder listings require both lexical and canonical admission under current host roots; current protected files/directories (including nonexisting inventory aliases) are checked per access. A denied local reserved-name file never falls back to Git or a second reader. Regular files are descriptor-checked, single-link and at most 1 MiB; binary, changed or oversized sources refuse.

Eight entries, 32 KiB per framed projection and 96 KiB of framed content per message; source tokens/input and directory traversal have separate finite caps. The complete acquired source is masked before line selection or byte cuts. Each projection has a nonce frame and outside-content notification. Labels are masked and control markers neutralized. Source errors become one fixed unavailable reason, without exception text.

Git diff uses the fork's decorated os.git.diff with HEAD and a local dot path filter. Git history uses os.git.log, at most 20 commits and a dot path filter; it returns commit records rather than importing a second Git runner or upstream patch formatter. URL reads use the decorated os.web.fetch only: existing per-hop DNS/IP pinning, provider/host/egress, URL-data approval, offline and cancellation rules remain mandatory. No credentials or headers are supplied by mentions. Any source capture, full-output or projection truncation reported by dispatch refuses the entry; it cannot expose a credential already cut before registry masking. The URL integration test runs the actual web guard with inert DNS/curl responses, never a network request. @problems/LSP and separate expansion HTTP routes remain pending.

[Runtime composition](../runtime/composition/runtime-mentions.ts) installs expansion after the turn's taint reset, inside its owned FIFO/policy frame and before inference. Read observation tightens provider policy first; saved deny/ask and dispatch refusals remain ahead of direct file reads. Scheduled tasks, goal rounds, worker briefs and reserved worker identities are not expanded. Every frontend using the loop shares this path; steering stays literal until a later turn. The TUI palette uses the same fresh inventories with the cached asynchronous working-directory index (up to 20,000 names); it has no raw Git subprocess or file-read fallback when the runtime service is missing.

Incognito dispatch disables tool-output spills. Retries rescan only the typed prefix. Automatic reads exclude skill directories to avoid implicitly importing instructions. Directory listings use Node’s path-based directory API, which cannot atomically verify an open directory against concurrent replacement.

[Block formatting](mention-block.ts) is shared with the TUI. New user turns retain their typed-only namedPathsText; legacy rendered blocks are also stripped when deriving read roots. Grounding personal names strips source blocks in live and stored chat lines. Source text cannot widen roots or vouch for a personal claim.

Checks: mentions, runtime-mentions, mention-input-order, TUI file mentions, read-scope-roots, name-grounding, conversation-turn, relevant Git/web guards, prompt and Windows gate tests; lint/imports/test types/docs.
