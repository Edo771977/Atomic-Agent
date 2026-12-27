# Tool result compression

Status: current
Owner: src/compressor/

Bounds local tool observations. Tail versus head preservation is intentional, especially for shell check verdicts; compression and transcript rendering are distinct local caps.

The compressor also retains the exact obtained output in non-enumerable, transient fields. The tool registry promotes that output into the result summary in `cloud` mode before transcript persistence; cloud batch commit skips the shared summary cap. Local serialization and summaries keep their existing shape; in local mode the registry may save the full output of a clipped result to a session file and put its path in the summary ([tool-output-spill.ts](../tools/tool-output-spill.ts)). Wrappers that add warnings use `retainToolOutput` so the complete output carries the same warnings. Explicit retrieval ranges and tool resource limits remain source boundaries; the context layer does not clip the returned text again. [Cloud seam tests](../agent/cloud-context-seam.test.ts) cover full results, warnings and cancellation.

Entry point: [result-compressor.ts](result-compressor.ts). Read the root instruction route and the underlying domain instructions before cross-domain changes.

For local Git diff, show, blame and clipboard reads the registry takes a [prefix](../tools/local-read-preview.ts) from the complete masked source before any spill. Git keeps its 4,000-line and 65,536-character limits. A successful spill still puts the retrieval path first. Incognito suppresses that file. Clipboard text never enters the spill list. The local clipboard preview counts omitted UTF-16 units after masking and CRLF normalization, including when a batch reduces its 8,000-unit allowance.

Active serve credentials from the shared in-memory process registry are masked before any summary cut, including terminal-tool summaries. Nested details in live results are masked too, as well as the transient full output, so neither step output nor cloud promotion can restore the ingress key. Other transient-source and local/cloud retention contracts above remain as documented.

Checks: `npx vitest run src/compressor` when tests are present; `npm run lint`; `npm run docs:check`.
