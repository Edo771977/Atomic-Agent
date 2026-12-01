# Managed local model/server lifecycle

Status: current
Owner: src/local-llm/

This area owns managed local model/server lifecycle. Read [AGENTS.md](AGENTS.md) before changing it.

## Entry points

- [daemon-lifecycle.ts](server/daemon-lifecycle.ts)
- [download-jobs.ts](downloads/download-jobs.ts)
- [download-worker.ts](downloads/download-worker.ts)
- [download-file.ts](downloads/download-file.ts)
- [models-catalog.ts](catalog/models-catalog.ts)

## Ownership and dependencies

Catalog/backend selection resolves model and server assets; download operations own resumable acquisition. Server management owns subprocesses and readiness; runtime/TUI consume these operations and supply cancellation and settings. External mode connects without owning the external server process. Read lifecycle or download details for the operation being changed.

## Task-specific reading

Read docs/lifecycle.md for daemon edits and docs/downloads.md for download edits; ../tui/AGENTS.md for their UI.

## Validation

`npx vitest run src/local-llm`; `npm run lint`; `npm run docs:check`. The production typecheck excludes tests; see [development checks](../../docs/development.md).

## Operation owners

- [Downloads](downloads/README.md): transfers, durable jobs, detached spawn/workers and paired model/projector acquisition.
- [Server](server/README.md): process/port/session/key/health ownership, launch policy, slots/context/SWA and throughput.
- [Backend](backend/README.md): installation/staging/version/update, platform assets and hardware selection/probes.
- [Catalog](catalog/README.md): model IDs/metadata, GGUF and Hugging Face resolution/endpoint.

Root [index](index.ts) remains the intentional compatible named-export API. [backend-paths.ts](backend-paths.ts) remains the sole shared disk layout; [chat-templates.ts](chat-templates.ts) remains at its existing source depth because import.meta.url determines dev/npm asset lookup. Its resolver and SEA lookup behavior are unchanged. Adjacent root tests stay with those contracts. No new barrels or forwarding modules were added.

Backend and server have existing cross-owner dependencies, but individual runtime modules remain acyclic; directory grouping does not imply a strict layer order. [Dependency policy](../../docs/architecture/import-boundaries.md) protects domain/interface boundaries. GGUF byte fixtures belong to tests rather than metadata implementation.

B7a5 adds [chat-start.pending](server/chat-start-pending.ts): a PID-only marker held across CLI/daemon/TUI startup, removed after settled success, error or cancellation. Nested starts share the marker; stale/dead/pre-boot owners do not prolong waits. First start creates the data directory before marking. [Review](../../docs/reviews/b7a5-start-marker.md).

The start-pending marker has a module-scoped `held` map in [chat-start-pending.ts](server/chat-start-pending.ts). It counts nested starts per data-directory path within this process: the CLI and daemon can hold the same marker, and only the last, idempotent release removes it, only while its PID still matches. The file provides cross-process visibility; the map keeps a same-process reader from treating its own orphaned marker as an active start. It is lifecycle bookkeeping rather than configuration. TUI starts hold it only in managed mode and release it after failure or cancellation settles.

W4.3c adds [bounded Core record reads](core/core-record-read.ts): up to three rereads, 50 ms apart, only while a file still exists. Unreadable records can retain a conservative Core authentication diagnosis; dead/awaiting-exit records cannot claim a live port. This is diagnostic evidence, not key authority. [Managed listener verification](server/managed-listener-identity.ts) uses the existing asynchronous OS identity rules before credential sends. A Core key refresh proves its listener first, calls status outside the operation lock, then rereads and verifies the persisted record under the lock before returning its key. A status snapshot whose updated record could not be committed supplies no key. The stop/reclaim identity and timeout policies remain unchanged. [Review](../../docs/reviews/w43c-core-refusal.md).
