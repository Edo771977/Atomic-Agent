# W5.2 review corrections

Status: current
Owner: docs/reviews/

## 1. Dotenv reintroduction

Before the fix, both real startup cases (`env-and-dotenv`, `dotenv-only` in `serve-key-startup.test.ts`) failed: the parent, ordinary child, key helper and worker inherited the key loaded from `.env`. The shared loader now skips the launch-only `ATOMIC_AGENT_API_KEY` entry, including case variants. A `.env`-only key remains unsupported for authentication: serve uses its generated/persisted key, and the `.env` bearer receives 401. An explicit launch environment key remains valid (200). Both cases now show no key in the parent, ordinary/helper/worker/shell/MCP children. All five real startups and the dotenv loader suite pass (21 tests).

## 2. Encoded values

The canonical URL-encoded sentinel in `process-secret-encoding.test.ts` leaked before the fix. A scoped registration now includes the exact value and its `encodeURIComponent` form, released together. The README explicitly limits the promise to these representations; Base64, hex, split values and arbitrary percent-escape composition are outside that guarantee.

## 3. Deep masking boundaries

Both tests in `secret-detector-boundaries.test.ts` failed before the correction: object property names exposed the known value and a subtree beyond 32 levels was returned unchanged. Property names now use the shared masker, including collision-safe renamed fields, and an over-depth container becomes `[redacted:depth-limit]`. The input remains unmodified.
