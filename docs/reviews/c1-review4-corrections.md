# C1 fourth review corrections

Status: current
Owner: src/agent-profiles/

PR #298 retains C1a–d and defers C1e. Main `6a3106eb7d1650c93b2e754c26f96ef18724897e` was merged in `c04a641a7f800af5bc99c2f007f0f5cad8e9b6a5` before these corrections. Each review point has a separate fix commit, authored with the noreply address.

## Changes and failing tests

All tests below are in `src/tools/fusion/fusion-delegate.test.ts`. The [before/after record](c1-review4-before-after.json) includes complete failing names and actual counts.

| Point | Commit | Failure before production changes |
| --- | --- | --- |
| 1. Reserve normalized basenames after file parsing rejection | `b0ecc7817d36ea1eafeba522e4f5ef9b7a7b0bf7` | `C1 fourth review: parse failures reserve basenames`: four malformed fields across user, trusted project and installed plugin files, 12 failures. Each previously selected a wider same-name copy; after the fix all fail with unknown-profile and start no worker. |
| 2. Preserve plugin tools presence | `d2b4a163fb3b3d017e3f46ac79ae6097de01b48f` | `C1 fourth review: plugin tools presence`: explicit empty array and empty string, two failures; absent and invalid-value controls already pass after point 1. The real runtime adapter now rejects explicit empty values and reserves their names. |
| 3. Use source-relative visible labels | `03a172b9204d4f34559c98aaa8ee8e5d446b07b7` | The 12 parsing cases plus the three previous unknown/forbidden-tool cases fail the relative-label assertions (15 failures). Operator diagnostics retain absolute origins; result warnings use user/project/plugin labels. |
| 4. Forward only requested rejections | `d3df09be5817c19b695fe4bebad7ede99b32a196` | `keeps unrelated parse, rejection and shadowing diagnostics only in the log` and `only exposes requested rejections, matching normalized names exactly`, two failures. Exact normalized name matching excludes unrelated failures, including names sharing a prefix. |

Point 1 covers `tools: [a, 1]`, `tools: 5`, 65 tool entries and descriptions longer than 1,000 characters. Uppercase `AUDITOR.md` tests basename normalization. Trusted project fixtures use the native canonical workspace path, including Windows temporary-directory aliases. Plugin cases install a disposable real plugin and include another valid unrestricted file with the same declared name. No plugin code executes while reading profiles.

Point 2 also verifies invalid array/scalar values and that only an absent tools field inherits the normal worker ceiling. Point 3 carries the reader-owned source label through both parsing failures and tool admission. Point 4 keeps all diagnostics in the existing operator log, without emitting shadowing notices or unrelated parsing failures in tool output. It supersedes the unrelated-warning behavior documented in the [second review](c1-review2-corrections.md).

The broad run also caught an unnecessary sourceLabel field on the settings profile object. The existing `loads an entry as a profile with the settings source and no file` assertion was reproduced red, then restored to green by deriving settings warning labels from the existing key. This correction is folded into point 3; the existing assertion is unchanged. The verification record preserves the initial broad failure and its passing rerun.

## Reproduction

Use Node and dependencies from the lockfile. The current focused regression command is:

```powershell
npx vitest run src/tools/fusion/fusion-delegate.test.ts -t 'C1 fourth review|C1 second review'
```

To reproduce a failing-before point, create a disposable checkout at that fix's first parent and copy only its test file from the fix commit into that checkout. Install dependencies there with `npm ci`, then run the relevant group from the table. For point 3 copy the test file from that commit so its source-label assertions and native trust fixture are present. Point 4's test-file-only type correction returns undefined instead of an empty record for absent settings; it changes no production behavior. No timeout or quarantine changes are required.

The confirmed point 1 and point 3 red runs used a separate checkout of the earlier production sources. Reports retain actual failing assertions, rather than substituting a simulated failure. The final focused run passes 26 tests. Browser-disabled research, a valid user override, forbidden selections and the previous empty-settings checks remain covered by the required area suite.

## Verification

The [verification record](c1-review4-verification.json) records required checks, counts and comparisons with current main. The exact required selection is run without exclusions:

```powershell
npx vitest run src/agent-profiles src/agent src/runtime src/config src/tools/fusion
```

The final run on production commit `d3df09be5817c19b695fe4bebad7ede99b32a196` reports 6,773 passed, six failed and twelve skipped across 467 files (exit 1). All six failures match current main by file and complete test name; there are no additional failures in the [final comparison](c1-review4-platform-comparison.json). Lint, imports, test types and docs checks pass, with 667 existing type diagnostics and no new allowance. The four focused files pass all 172 tests; C1e's three absence tests pass too.

The first broad run reported 6,770 passed, nine failed and twelve skipped. Its [initial comparison](c1-review4-initial-platform-comparison.json) retains the settings object-shape failure and two Git timeouts, alongside the six platform failures. The unchanged settings assertion passes after correction; both Git cases pass [exact-name reruns](c1-review4-rerun-comparison.json) on main and candidate with one worker and the original timeout. Both also pass in the repeated complete final command. No failure is suppressed or removed from the evidence.

The additional plugin guide command, `npx vitest run src/plugins src/skills`, is also run on candidate and current main under the same native Windows environment. Both report 650 passed, 13 failed and eight skipped; the [comparison](c1-review4-plugins-comparison.json) matches all 13 by file and complete test name, with no additional failure. An earlier restricted-process run reported 25 failures due to temporary-path aliases and host execution restrictions; it is not used as the native comparison.

The changed Fusion files are `fusion-delegate.ts`, its tests and README. The runtime catalog adapter is shared with Fusion. No C1 change touches chat export, crawl, tool-name resolution or external llama.cpp probes. Approval dispatch, provider policy, worker permissions, turn origin and the sidecar executeTurn seam are unchanged.
