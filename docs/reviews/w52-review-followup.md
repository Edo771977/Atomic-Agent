# W5.2 review corrections

Status: current
Owner: docs/reviews/

## 1. Dotenv reintroduction

Before the fix, both real startup cases (`env-and-dotenv`, `dotenv-only` in `serve-key-startup.test.ts`) failed: the parent, ordinary child, key helper and worker inherited the key loaded from `.env`. The shared loader now skips the launch-only `ATOMIC_AGENT_API_KEY` entry, including case variants. A `.env`-only key remains unsupported for authentication: serve uses its generated/persisted key, and the `.env` bearer receives 401. An explicit launch environment key remains valid (200). Both cases now show no key in the parent, ordinary/helper/worker/shell/MCP children. All five real startups and the dotenv loader suite pass (21 tests).

## 2. Encoded values

The canonical URL-encoded sentinel in `process-secret-encoding.test.ts` leaked before the fix. A scoped registration now includes the exact value and its `encodeURIComponent` form, released together. The README explicitly limits the promise to these representations; Base64, hex, split values and arbitrary percent-escape composition are outside that guarantee.

## 3. Deep masking boundaries

Both tests in `secret-detector-boundaries.test.ts` failed before the correction: object property names exposed the known value and a subtree beyond 32 levels was returned unchanged. Property names now use the shared masker, including collision-safe renamed fields, and an over-depth container becomes `[redacted:depth-limit]`. The input remains unmodified.

## 4. Single production registration API

`returns a release function for the production registration API` failed before the change: the exported register function returned void and had only test callers. The unused permanent map/API is removed. The scoped registration implementation is now named `registerProcessSecret` and is called by the production serve wrapper; same-label servers still own separate release functions and URL variants are released together.

## 5. Empty-registry trace path

The trace emitter already obtains the registered set and calls `maskSecretsDeep` only when that set is nonempty. Prompt/completion traversal is skipped without any registration; this fast path is retained. No additional production change is needed.

## Final verification against main

Merged `origin/main` at `31b37ca77` before publication. Lint, imports, test typecheck and docs checks pass. The final focused run passes all 485 tests, including the real five-mode startup matrix and shared masking boundaries. The exact required suite reports 7,439 passed, 25 failed and 192 skipped. Rerunning its failing files on main reproduces 23 failure names; the two remaining failures (global skill install and completed HTTP response) pass on both branch and main when their files are rerun with one worker (41 tests each). The complete suite is therefore not green; no skips or exclusions were added. Machine-readable details are in [w52-review-verification.json](w52-review-verification.json).

| Review point | Commit | Red-first evidence |
| --- | --- | --- |
| 1. Dotenv | `0fe8eaedb` | Both dotenv startup sentinels leaked into parent and children |
| 2. URL encoding and limits | `2c06dfec1` | Canonical URL sentinel leaked |
| 3. Deep boundaries | `c1a2ed810` | Key names and over-depth values leaked |
| 4. Production registration | `c507d9012` | Registration API returned no release function |
| 5. Empty trace fast path | Existing implementation | No additional change required |
