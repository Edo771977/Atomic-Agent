# Inference, parsing, admission and commit

Status: current
Owner: src/agent/step/

Read [agent instructions](../AGENTS.md) and the [module route](../README.md). Entry: [step-contract.ts](step-contract.ts).

step-inference.ts prepares the request and consumes the existing completion stream. step-parsing.ts and step-batch-parsing.ts synchronously parse and prepare/finish repair; the original model await remains explicit in step-executor.ts. step-batch-policy.ts owns batch shaping, step-evidence.ts admission, and step-commit.ts ordered session effects. step-errors.ts owns the single BatchValidationError constructor. No phase adds an unconditional async boundary.

Checks: `npx vitest run src/agent`; `npm run lint`; `npm run typecheck:tests`. Read [batching](../docs/batching.md) for dispatch or [recovery](../docs/recovery.md) for retries and progress.

Tool-name resolution happens at the first parsed-batch policy boundary, before terminal evidence and approval trim. It copies renamed calls rather than changing the provider payload or stable tool descriptors. Built-in spellings must be unambiguous across the complete registry. MCP resolution first requires a unique, explicitly bounded registered server, then compares only its raw tools without folding their dots. Final dispatch retains the fork's tool-filter and organization policy checks.

For a cut-answer continuation, names are resolved before the reply rewrite; its joined text reaches progress-note extraction on both initial and repaired parse paths. The rewrite does not change the provider payload or prepared stable prompt.

W10.2 keeps main's parser and callLike. executeStep opts into complete format evidence for the initial grammarSkipped response: a parsed call occupies the whole body as an array, array-only fence or valid single object. Repair uses the same complete array/object proof; calls salvaged from prose and implicit replies containing malformed call JSON become a fixed neutral reply without their reasoning. Existing parse errors remain errors, as on main. Native structured calls retain their adapter. Other initial transports keep main's behavior except the one-shot loop-breaker summary, which requires the same whole-value proof before dispatch and has no repair or continuation; see the limits in [recovery](../docs/recovery.md).

The [paired main test](step-main-parity.test.ts) freezes the two changed parsing/repair seams in test-fixtures/w102-main; the manifest pins the commit and normalized checksums. Other parser, adapter and resolver sources and existing main tests stay unchanged. Cost checks use 123 inert catalog registrations, complete steps and a same-test main baseline; the limit is 1.20× at 64/256/1024 KiB. Short cases alternate timed batches; long CPU-bound steps use their full measurement rather than repeating minutes of baseline work.

The 47 functional comparisons always run in the ordinary suite. The 63 cost comparisons run in the unconditional **W10.2 complete-step cost** CI job on every pull request and main push, independently of the ordinary suite's 30-minute deadline. To run the complete paired file locally, set `ATOMIC_AGENT_W102_COST_GATE=1` and run `node scripts/run-tests.mjs src/agent/step/step-main-parity.test.ts`. Without that variable only the cost group is skipped; its cases and 1.20× limit are unchanged.

The internal `onTransportCompleted` request hook closes a request-local CompletionBoundary before settlement/history. A private non-enumerable capability on the existing prompt event lets Fusion register its own clock; no event type, provider field or serialized payload is added. Rebuilt prompts share that request boundary. Repair/continuation spreads retain the hook but do not invent a missing request start.

Window-fit checks keep their main ordering after the initial and per-link prompt notifications. Both notifications carry the same private R10 boundary so a rebuilt attempt registers its own start before transport; a failed fit cannot produce a transport completion sample.
