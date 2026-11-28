# W5.2 third review

Status: current
Owner: docs/reviews/

## 1. Keychain and live environment writers

Before the fix, all six `serve-key-keychain.test.ts` cases failed: migration and setDotenvKey moved the owner key into the keychain, a legacy manifest entry restored it on reload, and provider/integration/swarm live writers could restore it under a configurable name. The real `keychain` startup case also failed the parent/ordinary/helper/worker environment assertion. The loader now skips legacy owner entries with a name-only warning before reading the keychain value. Migration and writers never put this name into the keychain. The same case-insensitive reserved-name policy prevents generic live writers from mirroring it to the environment. Fixed-name writers (mail, Telegram, Discord and policy pins) cannot name the serve key; the remaining generic assignments construct child-local environments rather than modifying the parent. The startup, config/writer/integration/swarm regression selection passes 147 tests.

## 2. Empty-known-set depth preservation

`preserves over-depth structured content when there are no known secrets` failed before the change because even harmless MCP-shaped content was replaced by the depth marker. The depth marker now requires a nonempty known-secret list; the empty-list behavior retains the original deep container. Both leak sentinels with a registered key still pass. All 89 detector/boundary tests pass.

## 3. Masking-only dotenv values outside serve

`masks the excluded dotenv owner value in ordinary runtime tool output without exporting it` failed before the fix: the shapeless value was absent from runtime known secrets. `masks the ignored dotenv owner before tool summaries are cut` then exposed the pre-cut compressor seam. The shared registry now owns a replaceable masking-only snapshot per config file; runtime tool/report/export masking and ordinary-tool compression consume it without adding it to process.env or to the server's trace registrations. Both regressions and the dotenv/tool-output/compressor selection pass (48 tests). Missing files clear their snapshot; failed reads retain the last successful snapshot rather than exposing a previously known key.

## 4. Terminal and trace shape policy

The broader serve-only masking is intentional: reply/finish summaries and trace prompts/completions use the shared detector's shape rules in addition to registered exact values. The CLI README now says so explicitly, and distinguishes this from ordinary-runtime masking-only dotenv snapshots. Documentation only; the existing trace empty-registry branch remains intact.

## Verification before the launch merge

Integrated main `624fef998` before that full verification run. Lint, imports, test typecheck (666 existing diagnostics, no new errors) and docs pass. The full requested CLI/HTTP/config/compressor/tracing/OS/MCP/runtime plus Windows-gate selection completes with **8,861 passed, 28 failed and 193 skipped**. A clean checkout of the same main reproduces 27 failure names. The only additional failure, Composio's real offline child CLI spawn, passes unchanged in isolated branch/main reruns (1 test each). No tests, timeouts or exclusions were changed to hide a failure; the full suite is not green. [Machine-readable comparison and red/green evidence](w52-third-verification.json).

| Point | Commit | Red-first test |
| --- | --- | --- |
| 1. Keychain and writers | `8277f9ccd` | Six fake-keychain/live-writer cases and real keychain startup |
| 2. Empty-known-set depth | `b0c5a0969` | Harmless deep structured content was removed |
| 3. Dotenv masking outside serve | `7f44e3bd9` | Ordinary output and pre-cut long-key sentinels leaked |
| 4. Shape policy | `30f3e7437` | Documentation only |

## Final verification after launch integration

Merged main `3afbbc85b` (launch/#321), preserving both CLI README sections and clarifying that W5.2 supports Windows stdin while launch retains its Windows environment ingress. Repeated all four checks successfully and reran the entire requested selection: **8,923 passed, 27 failed, 193 skipped**. All 27 failure names reproduce on the same clean main. The earlier Composio spawn failure passes in both isolated reruns and this final full run. The complete suite remains non-green; no exclusions, timeout changes or skip annotations were added. [Final per-name comparison](w52-third-verification.json).
