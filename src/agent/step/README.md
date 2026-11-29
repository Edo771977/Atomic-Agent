# Inference, parsing, admission and commit

Status: current
Owner: src/agent/step/

Read [agent instructions](../AGENTS.md) and the [module route](../README.md). Entry: [step-contract.ts](step-contract.ts).

step-inference.ts prepares the request and consumes the existing completion stream. step-parsing.ts and step-batch-parsing.ts synchronously parse and prepare/finish repair; the original model await remains explicit in step-executor.ts. step-batch-policy.ts owns batch shaping, step-evidence.ts admission, and step-commit.ts ordered session effects. step-errors.ts owns the single BatchValidationError constructor. No phase adds an unconditional async boundary.

Checks: `npx vitest run src/agent`; `npm run lint`; `npm run typecheck:tests`. Read [batching](../docs/batching.md) for dispatch or [recovery](../docs/recovery.md) for retries and progress.

Tool-name resolution happens at the first parsed-batch policy boundary, before terminal evidence and approval trim. It copies renamed calls rather than changing the provider payload or stable tool descriptors. Built-in spellings must be unambiguous across the complete registry. MCP resolution first requires a unique, explicitly bounded registered server, then compares only its raw tools without folding their dots. Final dispatch retains the fork's tool-filter and organization policy checks.

For a cut-answer continuation, names are resolved before the reply rewrite; its joined text reaches progress-note extraction on both initial and repaired parse paths. The rewrite does not change the provider payload or prepared stable prompt.

Format evidence keeps the entire suffix after reasoning. With an unclosed think block, the last complete parser-accepted call array must start on its own line (or occupy the whole think tail) and reach the end; earlier lists, links, JSON notes and fences remain reasoning; an explicit reasoning close tag is also accepted. Trailing prose is retained for the format check, never discarded by the parser's JSON salvage.

The initial response may use a complete single call object as well as an array, including when `grammarSkipped` is true. Repair still requires an array (or the supported foreign envelope when grammar was skipped). A clean array or an array-only code fence passes; an array followed by a sentence does not establish execution intent and goes to the one-shot repair.

Mechanical JSON repair keeps an output index instead of rescanning the growing output at each closer. A step-local repair cache is shared by parsing, native argument adapters and format admission: each identical text is repaired at most once across the initial completion and its one-shot repair.

Text inspection is also step-local: parser root spans and call candidates (identity, keys and positions) come from one lexical analysis per identical text, shared by admission and repair without a size-dependent fallback. Name lookup uses a registry-owned spelling index invalidated on registration changes; exact and ambiguous MCP identities keep their existing semantics.
