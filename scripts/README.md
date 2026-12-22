# Build and maintenance scripts

Status: current
Owner: scripts/

The test-only [Windows A2 runner](prove-windows-lsp-a2.ps1) requires
ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1, an unelevated Windows host, the
installed system Node and exact existing TypeScript/server package roots. It
keeps the protocol client on the host, uses inherited native pipes, records only
safe protocol metadata and applies the same 10-second ceiling to both modes.
Run the ladder one series at a time; stop at its first failure. Probe/Unconfined
is an explicit hypothesis positive control, never a production fallback.
[Study and complete measurements](../docs/plans/windows-lsp-a2-2026-12-13.md).
The default windows-lsp-a2.test.ts checks are simulated and launch no processes.

`npm run --silent upstream:status` prints a JSON inventory relative to `origin/main`. Use `-- --format markdown` for the summary, or `-- --fork-ref <ref> --upstream-ref <ref>` for another pair of commits. An explicit upstream ref is resolved locally, including offline. Without that option the script fetches the configured upstream into its remote-tracking ref. Each simulation compares one source commit against the same fork tree. A clean merge is evidence of textual compatibility only. Review the triage decision and path restrictions before picking. Counts by area include every area touched.

The native Windows core gate includes the registered-runner, process-probe, local consent and real CLI boundary regressions as whole-file critical checks. Linux's real subreaper/double-fork test runs in the Linux suite. [Runtime boundary contract](../src/cli/docs/tool-runtime-boundary.md).

[Real CLI runtime smoke](smoke-cli-runtime.mjs): `node --import tsx scripts/smoke-cli-runtime.mjs --disposable-account` exercises the actual CLI entry with inert `import --help` and a hard-refused `policy show`: empty/indirect environments, one real ApprovalGate request, unavailable consent and an unrelated terminal while another runner is alive. Run in a disposable OS account/container because production discovery deliberately ignores environment home overrides. It never performs an import.

Read [AGENTS.md](AGENTS.md) before script changes. [Bundling](docs/bundling.md) owns SEA/assets/signing/release details, including the Linux deb/rpm/AUR packages ([linux-packages.ts](linux-packages.ts)), their apt/dnf repository ([linux-repo.ts](linux-repo.ts)), the pure naming/layout module ([linux-packaging.ts](linux-packaging.ts), tested by vitest from `scripts/`) and the container smoke ([smoke-linux-package.sh](smoke-linux-package.sh)). The ACP registry entry for Zed and JetBrains ([acp-registry.ts](acp-registry.ts), pure part [acp-registry-manifest.ts](acp-registry-manifest.ts)) is generated from a release's digests and checked offline; submitting it is manual, see [packaging/acp-registry/README.md](../packaging/acp-registry/README.md). [Document checker](check-docs.mjs) is offline and validates active documentation; its self-test uses temporary fixtures. TypeScript script checks use tsconfig.scripts.json; production lint excludes scripts. Do not invoke release/signing/upload scripts merely to check documentation.

[Test types](check-test-types.mjs) reject new diagnostics against the explicit ledger; [self-test](check-test-types.selftest.mjs) uses temporary fixtures. [Test runner](run-tests.mjs) shares the quarantine registry with CI; [registry self-test](run-tests.selftest.mjs) verifies exclusions and workflow checks. See [local verification](../docs/testing/local-ci.md).

The native [Windows core gate](run-windows-core-tests.mjs) classifies each Fusion and verification test file explicitly. The shared worker-core and origin tests are critical whole-file checks, alongside the existing worker runner; C1 adds no exclusion or deferred test. W40.2a throughput tests are critical; the manifest regression executes the gate entry point with only its Vitest subprocesses intercepted, checking the actual arguments contain the whole file.

The nine unconditional W10.2 sample jobs and three **W10.2 complete-step cost** verdict jobs use the same registry runner on [the paired step tests](../src/agent/step/step-main-parity.test.ts), with `ATOMIC_AGENT_W102_COST_GATE=1` and a mandatory transport matrix selected by `ATOMIC_AGENT_W102_COST_PATH`. Together they run all 63 relative cost cases; the 47 functional comparisons also remain in the ordinary suite. Repeated pairs increase total CPU work, while separate runners keep the multi-minute 1 MiB cases inside their individual 60-minute budgets. Coverage and the 1.20× limit are unchanged. [Gate test](w102-cost-gate.test.ts) rejects missing transports, fail-fast, a missing/conditional/non-blocking job or a global transport override.

[Import checker](check-imports.mjs) resolves production dependencies with TypeScript, checks ownership even for type-only imports, and rejects runtime cycles. [Self-test](check-imports.selftest.mjs) uses disposable projects. [Boundary policy](../docs/architecture/import-boundaries.md) records scope and limitations.

[Offline process smoke](smoke-e2e.mjs): after `npm run build`, run `npm run smoke:e2e` (optional `-- --output /tmp/atomic-e2e-report`). It starts actual built CLI/sidecar processes, a loopback scripted LLM server and disposable state/workspaces. Assertions cover tools, approvals, streaming, repair, FIFO, steering, cancellation, persistence and clean exit. It starts with offline mode enabled and asserts zero outbound attempts, including telemetry, flags and updates. CI provides a loopback-only network namespace. No credentials or model downloads are needed. See [the smoke report](../docs/testing/e2e-smoke.md) for the separately performed CLI, native provider and PTY checks and the limits of canned completions.

[Self-host Docker gate](self-host-smoke.mjs) builds the actual pinned image and checks the filtered context, non-root execution, git/rg, protected file-key authentication, SQLite/work persistence, SIGTERM/reaping, offline runtime and loopback publication. It creates uniquely named containers/volumes and checks ownership labels before cleanup. Run `node scripts/self-host-smoke.mjs --output <evidence-dir>`; `--build-ca <public-ca.pem>` passes an already trusted build-only CA without disabling TLS. The separate [workflow](../.github/workflows/self-host.yml) uses this default build path, with no external model/provider. `--skip-build --image <local-image>` is an explicit debugging reuse and is recorded as such, not fresh-build evidence. See [self-host usage](../docs/user/self-host.md).

[CSV sales end-to-end runner](e2e-csv-sales.mjs): after a live three-role `atomic-agent run` of [the CSV sales fixture](../docs/testing/csv-sales-e2e.md), `node scripts/e2e-csv-sales.mjs --cwd <run folder> --log <stdout> --log <stderr> --run-exit <code>` runs our acceptance test and the agent's tests and records them, the persisted milestone state, the per-task verdicts and the receipts' spend in one JSON. Node built-ins only; its unit test needs no model.

[Artifact end-to-end runner](e2e-artifacts.mjs) reports delivery checks and persisted Fusion execution evidence after a live [document](../docs/testing/document-e2e.md) or [spreadsheet](../docs/testing/spreadsheet-e2e.md) run. It invokes the production `verify.run` file checks and reads the run's stored session, project and worker outcomes. The runner test uses local artifacts and disposable state without calling models.

[Run memory sampler](sample-run-memory.mjs) (issue #106): `node scripts/sample-run-memory.mjs --output <file> [--stop-private-mb N] [--interval-ms N] -- <command> [args...]` runs the command with this script's stdin, stdout and stderr, or `--pid <pid>` attaches to a running one, and appends one NDJSON record per interval (1 s): `{elapsedMs, kind:"sample", pid, privateBytes, residentBytes, processes:[{pid, ppid, name, privateBytes, residentBytes}]}`, the sums over the process and its children (a `.cmd` launcher's child included), between a `start` and an `end` record (`code`, `signal`). Windows reads `PrivateMemorySize64` and `WorkingSet64` through one long-lived PowerShell loop (the tree refreshed from `Win32_Process` every 5 rounds); Linux reads `/proc/<pid>/status` (private: `RssAnon` + `VmSwap`; resident: `VmRSS`); macOS reads `ps` (resident only, private null). Past `--stop-private-mb` (resident where private is unknown) it writes a `stop` record, kills the tree and exits 4; otherwise it exits with the command's code (1 after a signal), 0 when an attached process ends, 2 on a usage error. Node built-ins only, no network; its unit test runs short Node children.

[Fixture generation](generate-fixtures.ts) refreshes committed extractor fixtures only when run directly. Pass an output directory (`npx tsx scripts/generate-fixtures.ts <directory>`) or call `generateFixtures(directory)` to generate disposable fixtures; importing the module performs no writes. Its regression test uses a temporary directory and preserves committed fixtures.

[Session-swap paint check](tui-session-swap-paint.py): after `npm run build`, `python3 scripts/tui-session-swap-paint.py` (needs `pyte`). It drives the built TUI in a 120x34 PTY into a pyte grid and counts the rows with a non-default background before and after `ctrl+g n`, with Ink incremental rendering forced on (`ATOMIC_AGENT_INK_INCREMENTAL=1`) and off. `INCREMENTAL_RENDERING` in `src/tui/ink-render-options.ts` stays `false` until it passes.

[models.dev snapshot](generate-models-dev-snapshot.ts): `npm run models:snapshot` refetches https://models.dev/api.json and rewrites `src/llm/provider/models-dev/models-dev-snapshot.ts`, keeping only the services listed in `models-dev-ids.ts` and only context/output limits and prices. The file records its `MODELS_DEV_SNAPSHOT_DATE` (the committed one is from 2026-11-12), which the usage report shows beside costs estimated from it; snapshot prices only ever estimate spend and never make a turn cap or daily limit hard. It and the two Anthropic scripts below are the only ones here that reach the network; run it by hand and review the diff (ATO-647). Zero cache rates are omitted (they then price at the input rate) and models.dev's `context_over_200k` tier becomes `pricing.longContext`; the committed snapshot predates that mapping (its zero cache rates were removed by hand), so it carries no long-context tiers until the next regeneration.

[Anthropic price check](check-anthropic-prices.ts): `npm run prices:anthropic` fetches the official pricing page (https://platform.claude.com/docs/en/about-claude/pricing, its `.md` variant, else the HTML), parses the "Model pricing" table (base input, 5-minute cache write, cache hit, output; the Haiku 5.5 "for prompts over 100,000 tokens" row as `longContext`) and the "Fast mode pricing" table (as a multiple of the base rate), and compares them with the generated block of `src/llm/provider/official-prices/anthropic-official-prices.ts`. It prints added, removed and changed rows; exit 0 means the table matches, 1 that it differs, 2 that the page could not be read or parsed (a model listed twice, or with two "for prompts over" rows, included) or a model name is not mapped (unknown names are reported, never guessed; add the family to `mapModelName`). Retired rows are skipped. `-- --write` regenerates only the block between the `BEGIN GENERATED`/`END GENERATED` markers and moves `ANTHROPIC_OFFICIAL_PRICES_DATE` to today; review the diff. A write that fails (the file cannot be read, rewritten or saved) exits 4 with the reason. `-- --source <saved .md or .html>` reads a saved copy. It refuses to fetch in offline mode. The test parses a trimmed saved copy (`test-fixtures/anthropic-pricing-2026-11-15.md`) and never reaches the network. `/usage` says "price list from <date>; check <official pricing page>" once the table date is more than 90 days old (the page, not this script, which needs a source checkout).

[Anthropic live smoke](smoke-anthropic.ts): `npm run smoke:anthropic` checks the native Anthropic provider against the real API with the owner's own key, read as the runtime reads it: `ANTHROPIC_API_KEY` from the environment, else from `<stateDir>/.env` (put the key there once rather than typing a value into the shell, where a placeholder stays behind and overrides it); a malformed environment value (such as `...`) is never sent: the `.env` value replaces it with a one-line notice, else the run skips. It is not part of `npm test` or CI. Without a key it prints "skipped: ANTHROPIC_API_KEY is not set" with how to save it and exits 3 (skipped, so a wrapper never reads it as a pass); in offline mode it exits 2 without sending anything. It runs prompt caching (PASS when the second identical request reads from the cache), a one-tool round trip and an effort low/medium comparison on `claude-haiku-5-5` (`-- --model <id>` for another model in the official table), then prints the run's cost at the official prices. It refuses to start when the worst-case cost exceeds $0.25 unless `-- --max-usd <amount>` raises the cap, and stops once spend passes the cap. The key is never printed. Exit 1 means a check failed. Its unit test covers argument parsing, the budget, the verdicts and the key lookup. See [how to verify on your machine](../src/llm/docs/anthropic-messages.md#how-to-verify-on-your-machine).

## Windows scenario series

Run one batch per Windows host. With `ATOMIC_AGENT_SCENARIO_REPLAY_E2E=1`,
`node scripts/run-windows-scenario-series.ts` runs the whole live consumer file.
Optional arguments are Vitest test name patterns, one per series. For example,
`node scripts/run-windows-scenario-series.ts "live check true round " "live check text-visible round " "live check value-ok round "`
queues three series. Repeat patterns in the same command for more samples.
Each process closes before the next starts. A failed series still fails the batch.
Separate commands do not share the queue. The timing probe still requires
`ATOMIC_AGENT_SCENARIO_TIMING=1`. No deadline or inventory changes.

## Explicit Windows UIA diagnostics

The test-only windows-uia-native-proof.mjs and prove-windows-uia-hypotheses.mjs
require ATOMIC_AGENT_REQUIRE_WINDOWS_UIA=1. They inspect only an owned inert
WinForms fixture. windows-uia-diagnostics.mjs records helper ready separately from
spawn, work, exit and each parent receipt; startup is bounded at 15 s, UIA work at
5 s from ready, and exit/close at 5 s. Native clock duration also checks work.
Taskkill remains 2 s and no output limit is increased. The default tests mock
subprocesses and timers and never launch these native helpers.

prove-windows-uia-cancellation.mjs separately executes twenty cancellations and
matching-helper audits. The [final measurements](../docs/reviews/upstream-import-2026-12-12-night18-uia.md)
record the failed 60/60 gate and owner closure with limit. These scripts supply no
production backend, setting or consent surface.

[Resolved Node AppContainer study](../docs/plans/windows-appcontainer-runtime-2026-12-12.md) is test-only and gated by ATOMIC_AGENT_REQUIRE_WINDOWS_APPCONTAINER=1. It measures the installed runtime without system ACL writes; the default assessor uses simulated rows. No production backend is installed.
