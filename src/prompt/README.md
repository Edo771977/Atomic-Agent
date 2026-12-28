# Prompt assembly and cache contracts

Status: current
Owner: src/prompt/

This area owns prompt assembly and cache contracts. Read [AGENTS.md](AGENTS.md) before changing it.

## Entry points

- [build-prompt.ts](build-prompt.ts)
- [stable-prefix.ts](stable-prefix.ts)
- [token-budget.ts](token-budget.ts)
- [tool-descriptors.ts](tool-descriptors.ts)

## Ownership and dependencies

build-prompt composes the bounded model context from explicit session inputs. stable-prefix owns cache-sensitive catalog bytes; token-budget and conversation-pack own allocation and retained transcript cuts. Provider profiles determine framing, and tool descriptors supply catalog contracts. Assembly does not own durable session or memory stores.

[Model behavior mode](../llm/docs/model-mode.md) selects two projections. `local` retains existing budgets, packing and result aging. [Cloud assembly](build-cloud-prompt.ts) preserves full selected content in a persisted, append-only message history, with state updates after conversation. The [document budget](../agent/cloud-document.ts) applies at commit when a complete document batch would overflow a known window. It can recheck the unsent batch after one automatic compaction. Both paths share the stable prefix. Assembly and preview produce a pure candidate; runtime owns committing it before inference.

[prompt-breakdown.ts](prompt-breakdown.ts) reads a built prompt back into parts for the context panel (ATO-2355): one per stable-prefix `### ` section, the tool catalog and `### loaded-tools` split into built-in tools and one part per MCP server. It parses the assembled text only, never changes it, and the parts of a section sum to that section's token figure. An MCP server's part also lists its tools (ATO-2453); [prompt-part-shares.ts](prompt-part-shares.ts) does the pricing for both. [tool-schema-parts.ts](tool-schema-parts.ts) measures a `native_tools` request's `tools` array (`toolSchemaTokens`, unchanged) and splits it the same way into `toolSchemaParts`, which `buildPrompt` passes through to `BuiltPrompt.toolSchemaParts` only while the schemas are counted.

The 14 core filesystem entries in descriptor-A and the default JSON schema map consume explicit projections from [import-free operation contracts](../tools/os/fs/docs/contracts.md). Catalog positions, args text and serialized schema order stay unchanged. Rendering does not import execution or own its argument semantics. [Global conformance](../tools/tool-contract-conformance.test.ts) checks the actual catalog and requires unique descriptor names (the old [Git duplicates](../../docs/proposals/tool-catalog-deduplication.md) are gone); other families retain their existing owners.

## Task-specific reading

Read README.md and docs/assembly.md for prompt/budget edits; ../tools/AGENTS.md for descriptor/schema edits.

## Validation

`npx vitest run src/prompt`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

Context diagnostics only expose counts and fixed labels. MCP names come from `BuiltPrompt.contextMcpServers` and full tool names from `contextMcpTools`, captured from structured descriptors by `buildPrompt`; text in a skill or tool summary cannot authorize a namespace or a tool within an existing server. Schema names are checked against the descriptors measured for that native array. Legacy snapshots without full tool metadata retain coarse server rows. Unknown header-looking content receives the fixed label `other prompt section`. Measurement changes no model-visible bytes. Local schema reserves still measure the role's tools before step narrowing; cloud reserves measure the step's tools, and empty native arrays contribute zero as before.


Project instruction counts measure the body actually sent. Local mode applies PROJECT_SECTION_MAX_TOKENS (1,500 estimated tokens); cloud mode preserves the complete body and may therefore report a larger tokens.project value for the same project. Equal sent bodies have equal counts unless cloud density weighting applies. In cloud diagnostics the current project body is subtracted from the conversation row because it has its own project instructions row. The complete append-only journal remains in the model input, total, pair costs and compaction budget; diagnostics add no prompt bytes.

The cloud conversation gauge uses separate pressure fields in `ContextUsageState`: `conversationTokens` and `conversationCap` take `compactionBudget.activeTokens` and `cap`, including project updates and the context summary. Its percentage therefore tracks the compaction threshold while the section rows count each body once. The failure tag `prompt_history_tokens` uses the same complete history count. Local gauge and tag accounting are unchanged.

The context readout carries the budget’s own reply reserve: the local bounded reserve or the cloud raw cap. Only finite nonnegative numbers are admitted; zero is retained. The HTTP preview uses this same figure and falls back for legacy/invalid snapshots. This measurement changes no budgets, cloud pressure/project counts or prompt bytes.

For cloud sessions [token-budget.ts](token-budget.ts) keeps both historical floors (UTF-16 length and words) and prices dense code points individually. The same estimate sizes document previews, native schemas and reasoning, prompt diagnostics, checkpoints and model-summary chunks. When a document needs splitting, all scripts use the same 80% allowance on the weighted estimate. The final serialized candidate is checked again. A conservative estimate alone cannot establish that an already assembled request exceeds the provider window. The final capacity guard leaves ambiguous requests to the provider when the original estimate fits. No tokenizer runs in production. Local rendering and stable-prefix construction are unchanged.
