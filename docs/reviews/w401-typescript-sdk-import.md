# W40.1: TypeScript SDK proposal after the startup prerequisite

Status: current
Owner: docs/reviews/

This is the reopened SDK proposal for #233, from refreshed `origin/main` `7738f2cb9113a4c4ebc2921a956de4dd18bda839`. Origin is `https://github.com/Edo771977/Atomic-Agent.git`; upstream is `https://github.com/AtomicBot-ai/atomic-agent.git`. The [historical #370 deferral](w401-typescript-sdk.md) and its observed JSON/probe remain preserved. The prerequisite was fixed separately by #372, already on this base. At publication this client is not recorded as already imported on main; independent review and merge are coordinated separately.

Main advanced during publication to `a2c13dfa1` and was integrated. The sole conflict was adjacent W10.3/W40.1 documentation; both series and every new main test/manifest entry were retained. No sidecar protocol or launch source changed in that integration. Validation was repeated with fresh root/SDK artifacts after integration: 61 focused cases and 5 paired process cases pass, both artifact hash/mtime pairs stay unchanged during Vitest, and the static results were recorded below. The root test-type receipt is corrected by the R1 verification below.

## Complete source and new import

Merge `664e164270c2ee3ec36057c9e7f47cb8169dae8b` has exactly one source S in its second-parent range. Main had no SDK path or patch equivalent (`git cherry` returned `+`). The old rehearsal is not treated as an import. Tests were committed first on this new base in `80f844fb2`.

| Complete upstream S (13 files) | Actual new cherry-pick -x |
| --- | --- |
| `ed97e46bb3d0f25e097e88fdd5f92a49851f8c29` | `8dbfa23347525100586d4a23e7358cd147c06644` |

The source import had no textual conflict; sidecar README and Vitest discovery merged automatically. Adaptations follow separately. The duplicate discovery glob introduced by test-first setup was removed. Source author/committer addresses are noreply. The proposal's own source import is limited to #1615; accepted main ports arrive only through the normal integration above.

## Repeated fail-before evidence

Fresh unchanged S was transpiled with the installed TypeScript compiler to temporary `.mjs` files; only import suffixes changed. The new tests ran before the cherry-pick/adapters. Both the original fake peer and a separate serial peer backed by the fork's actual `TurnController` reproduce event contamination and duplicate approval callbacks.

| Phase | Observed RED |
| --- | --- |
| Unchanged S, complete first lifecycle/bounds group | 0 passed / 28 failed, no skip |
| Actual S build with the real compiled sidecar | 0 passed / 1 failed: second run contained `first` and `second` user events |
| Unchanged S, cyclic/oversized approval output | 0 passed / 2 failed |
| Prior local adapter, before graceful fatal teardown | 0 passed / 1 failed: child did not exit normally |
| Current adapter, before requiring approval ownership | 0 passed / 1 failed: unowned prompt reached a callback |

The original-source timeout cases use the existing 15-second Vitest ceiling: the unbounded client leaves the cancel-aware peer waiting. No timeout or quarantine was raised to hide a failure. The [compact receipts](w401-typescript-sdk-import-verification.json) record names, commands, source files/hashes and actual outcomes. The previous rehearsal is evidence only; it is not the new import.

## Fork adaptations

One client FIFO owns active run listeners and approvals and also serializes `start_session` barriers. Queued runs stay off the wire. Queued cancellation/iterator return removes only that operation; active cancellation invalidates callbacks and waits for both turn response and cancel acknowledgement before handover. Stale thread handles reject. Server main/router, public `runTurn`, locked `executeTurn`, C1/Fusion runner ownership and CLI/bootstrap/#351 code are unchanged.

Only an approval prompt with the current session ID can reach a callback; IDs are deduplicated per run. Decisions are explicit and once-only. Missing/failed/invalid/cyclic/oversized decisions deny; remembered `grant`/`grantHost` values are refused even through the low-level transport. Cancel/completion/exit discard late answers. External callbacks occupy a finite slot until actual settlement; saturation denies without invoking another callback. Inherited tool-child presence refuses launch before options.env can clear or overwrite it. No marker is removed and no owner/launch/session field becomes a credential or permission grant.

The protocol mirror matches fork request/event names, core payloads, approval categories, risk levels and closed request-error vocabulary. Project event views remain opaque; there is no project-card UI. Remote error text/stacks/stderr and synchronous Node launch-validation details are discarded from client error messages; unknown remote codes map to the closed fallback.

Frames, queued payload snapshots, pending requests/deadlines, streaming backlog, result history, approval IDs/callbacks and stderr have finite budgets. Queue overflow rejects excess work locally. Event overflow clears retained history/backlog and cancels before handover. Fatal transport failures settle all requests/queued operations, reserve at most one small shutdown control frame, then use finite EOF/termination/kill waits. This gives the fork an opportunity to cancel its owned work before forceful fallback. The private byte stderr tail is cleared on exit and withheld. Defaults, ceilings and per-case behavior are owned by the [SDK guide](../../sdk/typescript/README.md).

## Real process and CI artifact setup

The SDK process test imports the emitted SDK and launches the actual root `dist/sidecar/main.js`; there is no alternate bootstrap, argv mutation or fake sidecar in that test. Synthetic state/workspace and the existing loopback network tripwire isolate it. A scripted HTTP/SSE responder supplies local fixtures without a model or paid provider. The test verifies two concurrent runs, one explicitly denied filesystem write, queued cancellation without aborting its predecessor, active cancellation closing the held HTTP response, the next turn, session replacement, typed closed server errors and shutdown. It asserts an empty non-loopback-attempt log. Other unit tests use inert peers and start no runtime/model/tools/stores.

The default/no-canvas Linux test matrix's existing typecheck step becomes a real root build; Windows retains its existing real root build. Both prepare SDK build and explicit SDK test types before Vitest, then set `ATOMIC_AGENT_SIDECAR_ENTRY_TEST_BUILT=1` so #372 does not concurrently rewrite dist. The real SDK test requires both artifacts and never skips for missing dist. The SDK test command prepares both builds and types before its one-worker SDK selection. No extra global suite/job is added; no test writes a shared build directory during the configured CI run. A separate paired selection of #372 process tests and the SDK real-process test passed 5 cases with root-main/SDK-index hashes and mtimes unchanged during Vitest. Fatal close uses the ordinary 5-second phase budget, giving the fork its shutdown opportunity before bounded fallback.

The four SDK test files are one module block in the native Windows manifest; every existing file and #372 registration is preserved. Package stays private, Node >=25.7, no added dependency, publish/install hook or npm publication. The root lockfile/package do not change. The historical #370 report only receives a dated pointer to the resolved prerequisite/new proposal; original observations remain intact.

## Validation

Fresh install, separate root/SDK builds, SDK test types and all four root static gates were executed; exact results/limitations are in the evidence file. The focused run passes **61 tests in 7 files**, one worker: SDK, manifest, existing cancel scope and operator-only CLI seam. Full global/Windows-core suites and paid/live-model evals are not claimed. No self-review, approval or merge is performed by this implementation chat.

## R1 corrections before independent R2

C2 reviewed frozen #382 head `b762944ce63605256ab28f0c465b6290537d5dc9` and reproduced four P2 issues. Each correction has its own preceding failing test and separate commit; the first three are `cd5d03904`, `95ae0dabb` and `0a5a29253`, followed by the environment correction containing this receipt. This repair branch stays local for independent R2 before any push.

| Finding | RED before the correction | Corrected behavior / focused GREEN |
| --- | --- | --- |
| Queued approval callback starts after cancel | 1 failed | Recheck lifetime immediately before invocation; skip callback and release its bounded slot. 1 passed. |
| Late turn data accepted while cancel ACK drains | 1 failed | Ignore late reply/delta/approval data; still await both response and ACK before exactly one next dispatch. 1 passed. |
| `toJSON` injects a remembered grant | 1 failed, plus 2 failing hook/reentrancy cases | Serialize once, validate the immutable wire frame, recheck transport failure/capacity after hooks. 3 passed. |
| Implicit parent owner/launch credentials reach stdio | 5 failed, including the actual compiled sidecar | Omit both inherited names; reject explicit defined values before spawn, case-insensitively. 5 passed. A further passing control covers redundant undefined removals and nine inherited-marker variants. |

The stdio environment contract is deliberate: `ATOMIC_AGENT_API_KEY` and `ATOMIC_AGENT_TOKEN` are unnecessary for this transport and cannot be forwarded through `options.env`; explicit `undefined` remains permitted. Other entries retain overlay behavior, so this is not a general environment sandbox. Parent entries are untouched. The inherited tool-child check precedes options and continues to refuse presence, including empty/`0` values and casing aliases. The real-process probe uses inert sentinels, synthetic offline state and a test-only Node preload emitting presence booleans only; no argv/bootstrap replacement, credential value publication, HTTP authority or PID/route change is introduced. Both credential booleans are false and the network-attempt log is empty. The review demonstrated inheritance, not an authority escalation.

The earlier root test-type claim was too broad: byte-identical failures in two author working copies did not prove a defect on main. C2's canonical-LF copy passed. A controlled repeat in this same checkout confirms that result: unchanged root source was restored to exact indexed Git LF blobs, verified by blob hashes, with no tracked source/config/debt difference or global Git configuration change. `npm run typecheck:tests` now exits 0 with **665 explicit debt diagnostics and no new errors** (5,736 roots, 135 test TSX). Earlier CRLF failures remain historical observations; no fixture, compiler option or debt allowance was altered.

The first scoped run was 71 passed / 1 failed, and the paired run 5 passed / 1 failed: the existing real-turn fixture could not connect to its loopback responder inside the managed sandbox (`EACCES`). The frozen b762 emitted SDK reproduces the same transport failure. A fresh root build passed and the temporary diagnostic tracing was removed. Final real-turn verification permits the synthetic loopback connection with an approved sandbox override while retaining offline state, the non-loopback tripwire, finite deadlines and one worker; no real-turn deadline, fixture response behavior or production protocol was relaxed.

The paired process selection then passes **6/6**, including the unchanged real-turn scenario; root-main/SDK-index hashes and mtimes stay unchanged. One new reentrancy test initially imposed a 10 ms cold-process teardown race. It now uses the ordinary finite `close()` lifecycle, without changing request assertions/deadlines or production budgets. The stable version repeats **0 passed / 2 failed** against exact pre-P3 source `95ae0dabb` (transpilation/import suffixes only), then the complete lifecycle file passes **42/42**. This adjustment is contained in the serialized-frame correction commit above.

Final verification after that adjustment passes **72 tests in 7 files**, with **6 paired process tests in 2 files**, no skip and one worker. Root and SDK builds passed separately; SDK test types, root lint/import/test-type/docs checks pass. The root type ledger stays at 665 existing diagnostics with no new errors. Hashes and mtimes of root main and SDK index remain unchanged during the final tests. The four problem commits use noreply identities; no push, self-approval or merge is performed for this local R2 candidate.

## Separate spawn-lifetime follow-up to R2

C2's pending R2 of frozen `dda41d95bd71ff338bfa630c75262d9110b50b0f` confirmed the four R1 fixes, then found a pre-existing startup issue: a caller `options.env` getter can synchronously reenter `ping()` and start two processes; reentering `close()` can spawn after closure. Normal close can leave an orphan. This section covers only that one issue; it does not claim that the independent report is complete or that other findings are resolved.

Four tests failed before editing production (ping, close, close-then-throw, argument-iterator close). Two related probes cover an environment value coercion hook and a marker added during option evaluation. All six fail against exact frozen dda source transpiled to mjs with import suffix changes only; all six pass with the correction. The fixture starts inert NDJSON ping/shutdown peers, records only their PIDs, and checks for surviving children after normal close before any baseline orphan cleanup. No runtime, network, model or personal state is involved in these ownership probes.

Startup is now reserved before evaluating caller options. Synchronous reentrant launch requests reject with existing `invalid_options`, without a new queue; the original request can continue. Launch values are read once into primitive snapshots, then failure/close and inherited marker are rechecked before spawning. A getter that closes and throws preserves the closed error. String/undefined environment values and string arguments prevent Node's later coercion from running caller code after the check. Shutdown phases, owner/launch filtering, ACK/FIFO, protocol and budgets remain unchanged. No server, CLI/bootstrap/#351, runtime or root package/CI source changes are included. The new fixture is a support `.mjs` file used by the already registered lifecycle test; discovery and Windows manifest entries do not change.

Validation for this single follow-up: fresh SDK build and explicit SDK test types pass; **66 SDK tests in 4 files** and **6 paired real-process tests in 2 files** pass without skips, one worker. Root main, SDK index and emitted transport hashes/mtimes stay unchanged throughout Vitest. Imports and docs checks pass. The actual sidecar uses the existing R1 root artifact (root source is unchanged), synthetic offline state and the same approved loopback responder/tripwire. Root build/lint/test-debt checks are not rerun or claimed fresh for this SDK-only production change; the prior R1 canonical-LF results remain recorded separately. No global/Windows-core suite, push, approval or merge is performed. The prior dda head remains preserved on its frozen branch; this correction is a separate local candidate for narrow independent review.

## Main integration after independent R3

After the coordinator reported positive independent R3 on `5c6ceb155eae298b7de1750e15bcfcd2813cd1bc`, origin/main was refreshed to `eb36bb6bbef08c76ab14ad56dd3b55aad48b7355` (newer than the previously checked c08b595). Preflight merge-tree and the actual single normal merge both report only `docs/user/fork-differences.md`; production has no conflict. No open #351 branch is imported.

The resolution keeps main's W10.3a paragraph and the reviewed W40.1 proposal verbatim. The current proposal supersedes main's old W40.1 deferral status while retaining the historical report and link. Every other current main paragraph is preserved verbatim, including accepted updates to W14.3/W18.1, and both reviewed W40.1 triage lines remain. All 13 workflow files match the exact parent union. Windows manifest lists are exact set unions without duplicates: 3 core directories, 108 external critical files, 243 critical files, 132 supplemental files and 70 deferred files. Its complete content matches Git's automatic merge; no manual CI/manifest edit was made.

The entire `sdk/typescript` subtree is unchanged from the reviewed head, including all source, tests, support fixtures and README. The `sdk/typescript/src` Git tree remains `119d7c0b50a90fb025496911233b10fad8957b59`. SHA-256 of its canonical path-to-file-hash manifest is `258f3ec9b6f460263c057f39ada1e17dd78eeec33b6e17b4584aee1895ba71a0` (sorted UTF-8 compact JSON mapping each tracked path to SHA-256 of its Git blob). All source working-file hashes also match the pre-merge snapshot. The receipt contains the exact union counts and verification scope. This is a local integration candidate for delta review before push.

Fresh root build, separate SDK build/types and all four root static gates pass on that integrated tree. The one-worker selection passes **16 tests in 4 files**, no skip: **6 actual process cases** plus **10 CI/manifest/protocol checks**. Root-main, SDK-index and emitted transport hashes/mtimes stay unchanged during Vitest; all SDK source working-file hashes still match the reviewed head. Root test types report **5,789 roots, 136 test TSX and 663 explicit existing debt diagnostics**, no new errors; the reduction from the historical R1 ledger comes from accepted main, with no added allowance. Root production source matches pinned eb36bb6b; the sidecar README retains the pre-existing SDK documentation adaptation.

During gates another checkout advanced the shared origin/main ref to `672570ad6b514c2069b4d9faa3b9d0a3829b869c` through #389. This candidate keeps the single tested merge pinned to eb36bb6b (`MERGE_HEAD` verified); no second integration was performed or claimed. No global suite or open #351 import was added. The new local SHA is for coordinator delta review before push.
