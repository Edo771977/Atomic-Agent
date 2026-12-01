# W40.1: TypeScript SDK deferred at sidecar startup

Status: current
Owner: docs/reviews/

Update, 1 December 2026: the startup prerequisite was resolved separately by [#372](https://github.com/Edo771977/Atomic-Agent/pull/372), merged as `7738f2cb9113a4c4ebc2921a956de4dd18bda839`. This report and its observations remain the historical #370 deferral. The reopened client is a [separate proposal](w401-typescript-sdk-import.md), not an SDK import performed by #370 or #372.

Decision for #233: **deferred; no SDK source is imported by this PR**. The real Windows sidecar entry point exits with code 0 without reading or answering a ping. Fixing `src/sidecar/main.ts`, changing its argv to force the guard, or invoking `bootstrapSidecar` through a replacement launcher would cross the explicitly excluded server/CLI boundary. This PR records the prerequisite instead.

## Base and complete source census

The dedicated deferral checkout starts at refreshed `origin/main` `13c49e6e77b18b079686eff2412ad6ce31dfd3e7`, on 1 December 2026. Origin is `https://github.com/Edo771977/Atomic-Agent.git`; upstream is `https://github.com/AtomicBot-ai/atomic-agent.git`. [Execution reservation](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7305187886).

Upstream #1615 belongs to batch #1740. Its merge `664e164270c2ee3ec36057c9e7f47cb8169dae8b` has exactly one source commit in the second-parent range: `ed97e46bb3d0f25e097e88fdd5f92a49851f8c29`. The complete S changes 13 files: eleven under `sdk/typescript/`, the sidecar README and root Vitest config. Main has no SDK path, source trailer or patch equivalent (`git cherry` returns `+`); the recent PR census had no equivalent import.

During publication, main advanced to `d95703c62` (#365). The branch integrates it, retaining all new main tests and both W10.2b/W40.1 paragraphs at the sole documentation conflict. The sidecar startup source is unchanged; the failing startup evidence and non-doc static checks remain pinned to the refreshed base above. Documentation is checked again after integration.

The local rehearsal began at `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`. `src/sidecar/main.ts` and its guard are identical on that base and the refreshed base above. Rehearsal source commits are **not ancestors of this PR** and are not an accepted import.

## Reproducible failing prerequisite

Use the repository's Node >=25.7 and the root build:

```text
npm ci
npm run build
node docs/reviews/w401-sidecar-startup-probe.mjs
```

The probe uses only Node built-ins. It launches the actual compiled entry point with a temporary state directory and offline mode, submits `ping`, and never starts a session, model or tool. It also reproduces the exact guard in minimal files with ordinary and spaced filenames. It captures at most 64 KiB, publishes byte counts and closed observations instead of raw protocol payloads/stderr/paths, and removes only its verified temporary directory. Each child has a 15-second deadline. It does not import the runtime in its own process, adjust argv, or call `bootstrapSidecar` itself.

Observed on native Windows, Node 26.13.1, after a fresh `npm ci` and successful root build on the refreshed base:

| Observation | Result |
| --- | --- |
| Actual main response to ping | none |
| Actual main exit | code 0, no signal |
| Actual stdout / stderr | 0 / 0 bytes |
| Launch failure / deadline | neither |
| Inherited tool-child marker | absent; no marker removed |
| Minimal ordinary-path guard | naive comparison false; canonical comparison true |
| Minimal spaced-path guard | naive comparison false; canonical comparison true |
| Probe process exit | 1 (`blocked_entrypoint`) |

The cause is the direct-entry guard in `src/sidecar/main.ts`:

```ts
const invokedDirectly = import.meta.url === `file://${process.argv[1]}`;
```

On this platform the native argv path does not form the module's canonical file URL by string concatenation. Consequently the direct-entry body, including `bootstrapSidecar`, is never called. This is a startup prerequisite before NDJSON request dispatch, rather than a client framing, model, approval or cancellation result. The independent minimal guard comparison and the silent successful real-process exit distinguish it from a timeout, missing binary, missing dependency or server rejection. The [machine-readable observation](w401-sdk-verification.json) includes the source checksum and exact results, without local paths.

## Isolated SDK rehearsal, not a production import

Tests were committed first locally (`bded4775c`), followed by an actual `git cherry-pick -x` of the complete S (`21e7656a8`, no textual conflicts) and client adaptations (`e1df7738f`). Those commits remain isolated locally; this PR introduces no SDK package, build step, manifest entry or production change.

Unchanged S was independently transpiled to `.mjs` with only import suffix changes. Its first ownership group failed 6/6 cases and its bounds/replacement group failed 10/10. Both the upstream inert peer and a serial peer backed by the fork's actual `TurnController` reproduce listener/event contamination and duplicate approval callbacks. Other red cases cover queued cancellation affecting its predecessor, session replacement, delayed cancel acknowledgement, bounds, marker clearing and raw errors. The isolated adapted client passed 52 focused SDK/manifest/existing cancel-scope tests at one worker; its own build and strict test types also passed. These checks do not prove that the real sidecar can launch. The actual-entry probe above prevents that false conclusion.

No sidecar main/router, public `runTurn`, already-locked `executeTurn`, C1/Fusion runner ownership, marker/CLI restriction or other open port is changed. The package is absent from the deferral branch, with no npm publish, install hook or dependency addition. Local rehearsal patches are retained separately, not published as an import.

## Reopening conditions

1. A separately owned prerequisite must make the real sidecar entry point start on Windows, including paths with spaces, while retaining the fork's launch and tool-child/CLI restrictions. Add actual-process startup tests with temporary offline state; do not make the SDK mutate argv or install an alternate bootstrap wrapper.
2. Then import the single complete S with `cherry-pick -x` in a fresh checkout. Repeat fail-before tests using both peers and real startup, with exact once-only approvals, queued cancel isolation, active cancel handover, `start_session` replacement and closed errors.
3. Keep the package private and enforce declared frame, queued input, pending request, history/backlog, approval callback and stderr budgets through overflow/cancel/exit. Preserve the server's locked dispatch; add SDK build and Windows manifest coverage alongside the module's tests, preserving every other registration.
4. Run the required gates on the actual resulting branch. Independent Codex review and coordinated merge remain separate; this implementation chat performed neither.

## Verification accounting

The evidence file separates this deferral branch from the local rehearsal. On the refreshed base:

- `npm ci`: passed, 557 packages; no dependency or lockfile change.
- `npm run build`: passed, **root production build**. That is not an SDK build claim; the SDK is absent from this PR.
- `npm run lint`, `npm run imports:check`, `npm run docs:check`: passed. Checksum-verified Git bytes restored archives affected by checkout CRLF; archives have no content diff.
- `npx vitest run scripts/run-windows-core-tests.test.ts --maxWorkers=1`: 5 passed; all existing manifest registrations remain unchanged.
- `npm run typecheck:tests`: fails with the same pre-existing TS2345 x2 fingerprint drift at `src/agent/step-executor.test.ts:6493` as clean initial main. The old ledger describes `supportsSlotAffinity: false`, while current inference reports `boolean`; the old fingerprints are reported resolved. Logs are byte-identical across initial clean main and the refreshed base. No test or debt allowance was changed.
- `node docs/reviews/w401-sidecar-startup-probe.mjs`: expected failing prerequisite, exit 1 with `blocked_entrypoint`; no passing application test is claimed.

The experimental complete Windows core gate was not completed: its sandbox run encountered filesystem restrictions, the native rerun passed the candidate suites that had failed there, and it was stopped after the independent real-entry prerequisite was confirmed. No full Windows pass is claimed, and no test, timeout, manifest registration or quarantine is altered by this deferral.
