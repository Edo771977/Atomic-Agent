# Canonical direct entry for the Windows sidecar

Status: current
Owner: docs/reviews/

Separate prerequisite fix for the startup failure recorded in [#370](https://github.com/Edo771977/Atomic-Agent/pull/370). Base: refreshed `origin/main` at `d95703c62b59767e2d1810ac84cb6a5a7fdadf0d`, in a dedicated `codex/sidecar-windows-entrypoint-20261201` checkout. Origin/upstream were verified. The ten other open PRs were checked before editing: none changed sidecar main or its router, including #351. The documentation-only #370 remains separate and unchanged. This fix imports no #1615/SDK source.

The original guard concatenated `file://` with native argv. `isDirectEntry` now uses Node's `pathToFileURL(entryPath).href` and returns false for absent argv. Only the guard call and its tiny pure helper change production behavior. The existing direct-entry body still installs transport deadlines and calls bootstrap. Public `runTurn`, already-locked `executeTurn`, cancellation, C1/Fusion ownership, protocol/router and CLI permissions are untouched. No environment marker is cleared or rewritten by production code.

## Tests before the correction

Tests were committed first in `ba10e29ba`, then changed to exercise the actual compiled entry in `2f0480698`, still before correcting the guard. On native Windows:

- The extracted original comparison returned false for four expected matches: native path, spaces, percent/hash/Unicode and relative argv. **4 failed / 2 passed**; unrelated and absent argv stayed false.
- After a successful root build with the old main guard, both real direct-process cases exited 0 with no ping/shutdown response. **2 failed / 2 passed**; library import with absent/unrelated argv already passed. This is the behavioral startup RED, not a missing-export or timeout proof.
- An earlier source-loader probe had one cold-loader timeout and is not counted as definitive startup evidence. The final process tests use compiled modules instead.

The process regression compiles current root sources if no explicit prebuilt mode is selected, so a stale dist cannot silently pass CI. After `npm run build`, `ATOMIC_AGENT_SIDECAR_ENTRY_TEST_BUILT=1` reuses that actual build for the same cases. Children have a 20-second deadline and bounded output capture. Test compilation has a separate 60-second budget.

The path-with-spaces fixture physically copies the sidecar module's compiled files beside the original module directory, preserving relative imports and the actual main body. It does not use a symlink, mutate argv, supply an alternate bootstrap launcher or instantiate a fake server. All state is temporary/offline; the only requests are ping and shutdown. Assertions require one boot event, exactly one response for each correlation ID and clean exit. Library-import cases require no state initialization and preserve an inherited `ATOMIC_AGENT_TOOL_CHILD=1`. The existing operator-only CLI import test separately checks refusal before credential/config/database writes.

## Validation and scope

Commands and results are recorded in [the evidence file](sidecar-windows-entrypoint-verification.json). Fresh `npm ci`, the real root `npm run build`, lint, imports and docs checks pass. The focused run passes 114 tests in 24 files, including all ten new cases. `typecheck:tests` reports only the known TS2345 x2 fingerprint drift in `src/agent/step-executor.test.ts:6493`; its log is byte-identical to the clean-main baseline recorded during #370. No diagnostic allowance or unrelated fixture changes. The two new tests are registered alongside the other sidecar files in the native Windows manifest; every existing registration remains. The focused run covers the whole sidecar directory, the marker CLI seam and the manifest at one worker. The complete Windows core suite and live-model evals are not claimed.

The README documents direct/import behavior. No SDK package, SDK build, dependency, install hook, release or source-import status changes. Independent review and merge are coordinated separately; no self-review or merge is performed by this implementation chat.
