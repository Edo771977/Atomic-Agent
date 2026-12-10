# Agent turn and step execution

Status: current
Owner: src/agent/

A human-origin turn or applied person steering clears the previous approval refusal boundary. A continuation marked `userMessageOrigin: "runtime"` retains it, so automatic continuation cannot re-propose a declined action as a new approval question. The existing host origin contract is used; this adds no persona-consent consumer.

This area owns agent turn and step execution. Read [AGENTS.md](AGENTS.md) before changing it.

## Entry points

- [agent-loop.ts](agent-loop.ts)
- [step-executor.ts](step-executor.ts)
- [batch-executor.ts](batch-executor.ts)
- [tool-resource-class.ts](tool-resource-class.ts)
- [loop-detector.ts](loop-detector.ts)

## Ownership and dependencies

[agent-contract.ts](agent-contract.ts) and [step contracts](step/step-contract.ts) own the public data interfaces without loading executors. AgentLoop and executeStep remain the orchestration entry points; their existing root exports stay compatible. Normal step requests declare their usage-history owner explicitly; routing IDs alone confer no persistence permission. Repair/continuation requests retain this metadata. It is not copied into provider requests; runtime validates the owner birth and privacy at admission and completion.

- [Turn](turn/README.md): preparation, memory context, retry decisions, mutable turn state and finalization.
- [Step](step/README.md): request/stream, synchronous parse/repair, batch policy, evidence admission and ordered commit.
- [Dispatch](dispatch/README.md): synchronous gates and resource scheduling; batch-executor is a compatibility facade.
- [Progress](progress/README.md): fingerprints, notices, thresholds and observation helpers. ToolLoopTracker remains the single state owner in loop-detector.ts.
- [Policies](policies/README.md): plan/fusion restrictions, claim/link evidence and tool-set admission.
- [Goal](goal/README.md): goal mode rounds, checks, judge and the goal stored with the session.

[status-snapshot.ts](status-snapshot.ts) is read-only over the loop: it folds a turn's events into the short status every surface prints for `/status` (plan progress, what runs now, the last result in stable words, blocked on an approval, time, steps) and decides when a long turn or task is due an automatic snapshot. It never feeds back into the turn.

Session state and dependencies are passed explicitly. Root orchestration retains the original await points: synchronous parse and recovery must not yield before dispatch, retry or steering closure. Read the mechanism documents before changing these decisions.

The 14 core filesystem taxonomy entries select their unchanged classes from [import-free operation contracts](../tools/os/fs/docs/contracts.md). The taxonomy still owns classification lookup and batching policy; it does not import execution/registry or infer role permissions from readonly metadata. Other tools retain their explicit existing entries. [Global conformance](../tools/tool-contract-conformance.test.ts) checks canonical classes and unknown-name behavior alongside actual registrations.

## Task-specific reading

Read docs/batching.md for dispatch, docs/recovery.md for failures/progress, and ../prompt/AGENTS.md plus ../llm/AGENTS.md for inference changes.

## Validation

`npx vitest run src/agent`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

[Stage 07 acceptance](../../docs/testing/stage-07-validation.md) records extraction/API evidence, callback-order tests and the paired development case study. Its observed source output is not total model context or a performance guarantee.

[reply-polish.ts](reply-polish.ts) (ATO-967) cleans the model's final `reply` text once, at commit, when the turn names a chat surface (`RunTurnOptions.answerChannel`, the same field that picks `### answer-style`: terminal, desktop, Telegram, Discord). It is deterministic and never rewrites fenced or inline code. The recorded turn and the `assistant_reply` event carry the polished text; the event's `rawText` keeps what streamed. CLI, plain HTTP, scheduler and fusion-worker replies are left as written. `ATOMIC_AGENT_REPLY_POLISH=0` turns it off. [close-streaming-markdown.ts](close-streaming-markdown.ts) is shared with the TUI's streaming bubble.

The injected [compaction control](compaction-control.ts) runs at a safe boundary before inference, after completed batches. The loop supplies the same pure prompt input as step inference, then drains late steering. Runtime owns subcalls and persistence; see [context compaction](../runtime/docs/compaction.md).

B7b2 resolves full tool-name spellings before every batch check. Built-in nonexact names compare against the complete catalog. MCP names first identify exactly one registered server using explicit `mcp.<server>.` or `mcp__<server>__` boundaries; its spelling may vary only by case. Only then are underscore/hyphen variants compared inside that server's raw-tool segments, preserving raw-tool dots. Ambiguous servers or tools stay unknown in either registration order; exact identities remain exact. Missing namespaces and letter typos are never guessed. Authorization continues on the registered identity at dispatch. [Review and boundary matrix](../../docs/reviews/b7b2-tool-names.md), [review corrections](../../docs/reviews/b7b2-review-followup.md).

Spelling repair is ASCII-only. Non-ASCII input to the resolver is refused before case folding, wrapping or exact lookup; non-ASCII registered candidates are also excluded from spelling repair. Kelvin-sign folding cannot create an alias in either direction, and a BOM is never silently removed by trim.

Names containing a template marker (`<|`, including the literal HTML-escaped `&lt;|`) are refused rather than repaired by truncating their tail. Ordinary quotes, empty-call wrapping and trailing punctuation retain their bounded handling.

The 64 KiB complete-step cost cases discard a fixed balanced main/branch/branch/main warmup before the existing paired medians. Larger cases retain their current sampling. Calibration is selected only by the reference; all fixed samples are retained and a steady 30 percent slowdown still fails the unchanged 1.20 limit.
