# W5.2 review corrections

Status: current
Owner: docs/reviews/

## 1. Dotenv reintroduction

Before the fix, both real startup cases (`env-and-dotenv`, `dotenv-only` in `serve-key-startup.test.ts`) failed: the parent, ordinary child, key helper and worker inherited the key loaded from `.env`. The shared loader now skips the launch-only `ATOMIC_AGENT_API_KEY` entry, including case variants. A `.env`-only key remains unsupported for authentication: serve uses its generated/persisted key, and the `.env` bearer receives 401. An explicit launch environment key remains valid (200). Both cases now show no key in the parent, ordinary/helper/worker/shell/MCP children. All five real startups and the dotenv loader suite pass (21 tests).
