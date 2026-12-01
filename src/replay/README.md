# Prompt drift replay

Status: current
Owner: src/replay/

Compares the current stable prefix against recorded trace metadata. It does not simulate the external world or guarantee deterministic model output.

Trace replay includes the configured Atomic Mail address in the stable prefix when the runtime environment holds an inbox key. Replaying a trace does not contact Atomic Mail. A change to the address or key availability since capture can change the prefix hash.

Entry point: [replay-session.ts](replay-session.ts). Read the root instruction route and the underlying domain instructions before cross-domain changes.

Checks: `npx vitest run src/replay` when tests are present; `npm run lint`; `npm run docs:check`.

`replayInference` re-sends recorded prompts through the client it is given. It is not wired to a command; a caller in a constrained folder must pass a registry provider (guarded, issue #60), not a raw `LlamaServerClient`, or the folder's provider and endpoint checks are skipped ([provider policy](../llm/docs/provider-policy.md)).
