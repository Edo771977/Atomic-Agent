# Shared mention parsing

Status: current
Owner: src/mentions/

First partial import of upstream #2031: [mention-kinds.ts](mention-kinds.ts) parses diff, bounded git history, file line ranges, HTTP(S) links and palette suggestions. It performs no reads, network, command execution, memory access or writes and is not connected to the composer or HTTP. Parsing a link grants no authority to fetch it.

The full expansion remains pending: validate read scope and protected real paths before access, mask before truncation, preserve byte/count budgets, wrap outside content with a nonce and notify the calling session. Git needs the fork guard plus upstream #2187 (contenitore #2290); URL activation requires #2078 and TUI/runtime paths require #2127/#2129. All new routes will retain bearer and scope checks. No shell, tool, prompt or grammar is changed by this slice.

Checks: `npx vitest run src/mentions`; `npm run lint`; `npm run imports:check`; `npm run docs:check`.
