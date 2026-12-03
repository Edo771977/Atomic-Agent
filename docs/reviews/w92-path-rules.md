# W9.2 and W9.2a — reviewed path rules

Status: current
Owner: docs/reviews/

In an idle public TUI chat with a saved birth and canonical workspace, run
`/own --rule .atomic-agent/rules/prose.md review [arguments]`. Both the named
command and this single rule are reviewed for this turn. For an ordinary request
without a command file, use `/own --rule .atomic-agent/rules/prose.md -- Review the draft`. The preview shows the
command input, the applicable model route, the SHA-256 of the entire rule source, and the complete projected rule data.
Use its one-time confirmation code. The running turn uses the snapshot shown
in the preview. Editing the file can affect a subsequent preview.

The rule file can also be `.cursor/rules/NAME.mdc`. Its frontmatter accepts
`paths` or `globs`. For example, `paths: ["*.md", "notes/**"]` matches a
Markdown basename or a relative path under `notes`. Up to eight plain globs,
96 characters and three asterisks each, are accepted. Rule source reads share
the command preview's byte allowance and are limited to 2048 bytes. The
ordinary command read restrictions, secret check and route recheck apply.

A matching admitted command reference (`@{note.md}`) can activate the rule
immediately. Otherwise the turn waits for an actual regular file read by
`os.fs.read`, written by `os.fs.write` at its final approved target, or
created/updated by an applied `os.fs.patch`. The latter two verify the open
writer and publish the observation after successful completion. The temporary
observation requires a canonical path, a single link, and matching device and
inode. An inconclusive observation leaves ordinary tool behavior intact.
Patch previews, refused patches, deleted paths, other tools and past turns
supply no observation.

A private TUI match notice contains no file name, patterns, or body. The next
local or cloud prompt includes the complete labeled data in its variable tail
if its estimated cost fits 5% of the window and at most 2048 tokens. The
context readout for that prompt can show the numeric **project rules** row.
Missing budget omits the entire block. The conversation, stable prefix and
cloud journal receive no rule record from this mechanism. Rule wording grants
no tool permissions. The approval and attachment expire with the turn.

## Upstream coverage

- **#1825** (`78e4421a27b3b8222ed24f6c6f4b11f6cd1812a9`) contributes the
  frontmatter parser and file matching semantics. This adaptation requires a
  single selected source at the normal reviewed command entrypoint.
- **#2054** (`5b9ed05dcc41d67d5deb878d10a1092872dce095`) contributes the
  bounded tail, token reporting and change-triggered attachment semantics.
  The fork uses descriptor observations, a turn-bound TUI notice and token
  counts. Global rule discovery, persistent activation after restart, extra
  mutation tools and a client-facing SSE event remain outside this port.
  Ordinary chat, headless turns and commands without a selected rule keep
  their existing behavior.
