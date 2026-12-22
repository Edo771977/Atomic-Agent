# Development and verification

Status: current
Owner: repository maintainers

## First signed Windows release with Node 26

- [ ] After SEA injection and signing, unpack the actual release archive. Locate `atomic-agent.exe` and the bundled `skia.win32-x64-msvc.node` (use the corresponding architecture for ARM64). Fail if either is missing.
- [ ] Run `signtool verify /pa /v "$file"` for each file. Require exit 0, a trusted chain and a valid timestamp.
- [ ] For both, run `Get-AuthenticodeSignature -LiteralPath $file`. Require `Status` equal to `Valid`. Match `SignerCertificate.Subject` against the approved release publisher and `SignerCertificate.Thumbprint` against the DigiCert KeyLocker certificate selected by `SM_CODE_SIGNING_CERT_SHA1_HASH` in the release workflow.
- [ ] Record the archive hash and verification results before publishing. An unsigned local build cannot establish release provenance.

## Environment

Use Node >=25.7 (the package/Volta floor supports ESM Node SEA) and `npm ci` with the lockfile. npm 12 runs a dependency's install script only when `allowScripts` in package.json decides it: `esbuild` is allowed (its platform-binary check); `better-sqlite3` 13.x ships prebuilt N-API binaries and is denied, because npm 12 still reports its implicit `node-gyp rebuild` (it carries a `binding.gyp`) and compiling would only replace the prebuilt binary; `fsevents` (ships its prebuilt binary) is denied. (`@sentry/esbuild-plugin` 11 no longer pulls in `@sentry/cli`, so it needs no entry.) Older npm ignores the field. `scripts/allow-scripts-policy.test.ts` fails when a lockfile package with `hasInstallScript`, or one shipping a `binding.gyp`, has no name-only decision, or an entry no longer matches one. Unit tests set an isolated ATOMIC_AGENT_STATE_DIR; never use personal state for fixtures. Root and local AGENTS.md govern contributor work; read the affected areas explicitly even if your client does not discover them automatically.

## Check surfaces

- `npm run imports:check` validates [dependency ownership](architecture/import-boundaries.md) and rejects production runtime cycles. `npm run imports:self-test` verifies its failure cases using temporary projects.
- `npm run lint` checks production TS/TSX, not test types or style formatting.
- `npx vitest run src/<area>` or named test files runs affected existing behavior. Cross-domain changes need seam tests.
- `npm run docs:check` checks active local links, metadata, legacy pointers and instruction budgets offline. `npm run docs:check -- --self-test` exercises failures using temporary fixtures.
- `npm run build` compiles and copies starter skills; use when output/build paths matter.
- `npm test` runs the configured unit/integration suite. `npm run test:ci` uses the same suite and quarantine registry as PR CI; both former exclusions are released. See [local CI and quarantine](testing/local-ci.md).
- CI also tests a scoped document-extractor install with the optional canvas package removed. Consult the workflow rather than deleting optional dependencies in your normal working install.
- A separate native Windows core gate uses Node 26.15.1 and `npm ci` run by npm 12.2.2 with `--strict-allow-scripts` (an undecided install script fails the install), checks production/test types and the build, then runs `node scripts/run-windows-core-tests.mjs`. Its explicit whole-file scope covers candidate promotion/durability/recovery, bounded dependency-link fallback, verification refusal, global worker concurrency, outcome metrics/routing, native compiler invocation and execution-timeout reporting, SQLite constructor cleanup, browser/file-URL read scope, declined-write enforcement, and portable CLI/TUI/process fixtures, plus the pure eval harness config. The private SDK has a separate build and test-type step. SDK process tests require a current root/SDK build before Vitest; set `ATOMIC_AGENT_SIDECAR_ENTRY_TEST_BUILT=1` for wider selections so #372 reuses that root artifact. CI prepares both artifacts before tests. Every test file in `src/tools/fusion/`, `src/tools/verify/` and `sdk/typescript/src/` must be listed in the script's `criticalFiles` or `deferredFiles`; `scripts/run-windows-core-tests.test.ts` (Linux suite) and the gate itself fail on an unclassified or stale entry. Additional whole test files outside those three directories are listed in `supplementalFiles`; the gate validates that they exist, occur once, remain outside the core lists and are not quarantined. The runtime catalog seam is explicitly critical outside that directory-wide scan. The Linux default-install full suite and no-canvas leg retain their existing scopes; the default Linux job also runs `npm run eval:agents:lint` and the pure harness tests, even when an earlier check in the job failed (provided `npm ci` succeeded). The workflow token is read-only (`contents: read`). The Windows core gate is a required reliability surface, not a claim that the full Windows suite passes: the full unfiltered Windows suite still includes tests needing genuine file/directory symlink privileges, a usable Bash interpreter and POSIX permission semantics. The audit preserves those tests and reports their environmental failures separately; it adds no skip or quarantine to make this gate pass. New regressions in this scope may not be quarantined.
- `npm run typecheck:tests` checks all src TS/TSX against concrete existing debt and rejects new errors or reduced coverage. `npm run typecheck:tests:raw` intentionally exits nonzero until that debt is eliminated; `npm run typecheck:tests:reduce` only removes resolved entries. `npx tsc -p tsconfig.scripts.json --noEmit` checks TS build scripts. These are separate from production lint.
- Runtime evals (`eval`, `eval-memory`, `eval-agents`) have their own configs, datasets and provider/server requirements. Check each harness README first; do not equate a stub run with a real model benchmark. The [CSV sales end-to-end fixture](testing/csv-sales-e2e.md) is a live three-role run by hand, recorded by its runner; its own parts are unit-tested.

Bug reports can use the [structured issue form](../.github/ISSUE_TEMPLATE/bug.yml). UI pull requests can attach before and after evidence in the [PR template](../.github/pull_request_template.md).

## W10.2 complete-step cost

Each required transport job checks seven inputs at 64, 256 and 1024 KiB.
CI runs three copies of the entire transport on separate runners. Each
uses the original file order and has independent module, JIT and heap state.
Starting fresh for each case produced simultaneous spikes on 256 KiB
grammar data arrays. Running all three copies together on one runner
sometimes exceeded the unchanged 60-minute deadline. In the
[original measurements](plans/w10-2-cost-stability-2026-12-14.md) all six
pairs in one process were slow. Adding pairs there could retain that bias.

The nine sample jobs each upload one file with 21 ratios. Three required
verdict jobs read the files for their transport. The local command below
uses three processes on the same host, so allow for CPU contention.

Each process compares the candidate with the same two hash-checked frozen
modules. Both sides use the current catalog and simulated provider and
dispatch. After the balanced 64 KiB warmup, a reference step under one
second selects six timed pairs. Within each pair the executors switch
order after every matched step until both have accumulated at least
500 ms. This shares short-lived load and garbage collection across both
sides, especially when parsing thousands of small arrays. All steps count.
Larger inputs retain their [paired sampling](../src/agent/step/README.md).
The log shows each process's paired ratios, then all three final ratios,
their median and the verdict. The cost check fails above 1.20, including
when two ratios are just over the limit. Each individual ratio above 1.35
produces a warning even on a passing case. Investigate repeated spikes.
A missing, invalid or failed measurement is a test error. No retries.

After `npm ci`, run a whole transport with the CI command below. Substitute
`grammar` or `native_tools` for `skipped` for the other jobs. The second
command selects only the original noisy case. Leave the gate unset for
ordinary tests.

```sh
export ATOMIC_AGENT_W102_COST_GATE=1 ATOMIC_AGENT_W102_COST_PATH=skipped
node scripts/run-tests.mjs src/agent/step/step-main-parity.test.ts
node node_modules/vitest/vitest.mjs run src/agent/step/step-main-parity.test.ts -t "64 KiB skipped: .*data arrays"
```

## Task routes

- Prompt change: [prompt instructions](../src/prompt/AGENTS.md), [assembly](../src/prompt/docs/assembly.md), [profiles](../src/llm/docs/profiles.md); run prompt and profile/grammar tests.
- Add/change tool: [tool instructions](../src/tools/AGENTS.md), [contract](../src/tools/docs/contracts.md), [batching](../src/agent/docs/batching.md); run its tests plus role/schema/resource-class tests.
- Migration/default: [config instructions](../src/config/AGENTS.md), [compatibility](../src/config/docs/compatibility.md); run schema/load-config and affected-domain tests.
- MCP UI: [TUI instructions](../src/tui/AGENTS.md), [MCP instructions](../src/mcp/AGENTS.md); [feature guide](../src/tui/mcp/README.md) locates all MCP views/state/input/tests. Run tui/mcp, shared config and HTTP route seam tests for persistence changes.
- Model download: [local model instructions](../src/local-llm/AGENTS.md), [download ownership](../src/local-llm/docs/downloads.md); run local-llm download tests and affected TUI tests.
- Terminal rendering (alt screen, mouse modes, resize, exit restore): [real-terminal tests](../src/tui/pty/tui-real-terminal.test.ts) run `atag tui` under node-pty + @xterm/headless. Not installed by `npm ci`; run `npm install --no-save node-pty@1.1.0 @xterm/headless@6.0.0 && npm run build && npx vitest run src/tui/pty` (CI: `TUI (real terminal)` workflow).

## Documentation

Current source/tests establish behavior. Local README/docs explain it; AGENTS states constraints and reading routes. Archived rollout narratives and proposals do not establish defaults. Use Status and Owner in module guides and mechanism docs; retain named local sources/tests. Root compatibility pointers have one canonical destination list in docs/document-moves.json.

Do not mass-read the archive or every guide before a small edit. Update only relevant contracts and their links. Validate instruction discovery in a fresh invocation; current chat instructions do not reload themselves when files change.
