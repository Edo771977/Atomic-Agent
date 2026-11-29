# W10.1: text and GBNF

Status: current
Owner: src/llm/

Imported individually with cherry-pick -x: 49a6ab7163511f628e2d5e17d083f27e2e4b19c1 (#1830) and 677af90a973ecb1ffd46042206a4256bca631a8f (#1833).

The thinking-tag workaround is restricted to Ollama Cloud. Native and flat messages, text parts and serialized tool arguments use visible brackets; actual reasoning fields are untouched. SSE framing and transports are unchanged. The pre-import snapshot records the stable prefix hash, sent history and TUI transcript projection. It is not regenerated after importing production changes. The contract test runs actual prompt construction, per-profile production array grammar, the SSE client, stream parser and final batch parser on the same note/reply array. Bare-object output remains refused.

Conflicts with W4.2 retain the fork's per-request image model, native wire translation, Privacy Shield archive, physical-request admission, usage and temperature repair. The new text option is added alongside them. Native-history tests retain the fork's symbol metadata on tool results. The upstream grammar comment is shortened to stay under the existing 16 KiB request-size check; accepted language is unchanged. At execution, notes neutralize model control markers and check both original and expanded length; no grammar is needed. Existing disabled-memory registration, scope, confirmation and incognito guards remain in force.

Tests preceded production edits. The initial upstream regression run failed 7 tests with 202 passing. The added contract/memory run failed 5 tests with 9 passing; failures demonstrate unsafe wire text, unguarded note closing and unsanitized persisted notes. Existing execution tests exercise disabled notes and incognito; scope/confirmation rules are not changed. Both new test files are explicitly classified in the Windows gate.

Final checks: npm ci, lint, imports:check, typecheck:tests and docs:check pass. The requested area run has 5655 passed, 3 skipped and 4 failed; all four failures reproduce on main (two Windows symlink cases and two child-start timeouts). An additional Ink render snapshot made on main matches the branch, including expanded literal tool output. The final text/TUI/Windows gate comparison passes 16/16. No full-suite success is claimed. [Recorded results](w101-verification.json).
