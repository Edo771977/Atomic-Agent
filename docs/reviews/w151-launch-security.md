# W15.1: launch with restricted process-bound credentials

Status: current
Owner: docs/reviews/

## Provenance and fork adaptations

Imported upstream #1796 with three separate `git cherry-pick -x` commits: `77d5f836df3bf60053e455db8a840fe18b23c1b8`, `060206edfcdf346a4ae688053aec4d53fbca0fd3` and `9a9c8de46208e4f09d62b66dc1a5449f18a9ec3f`. The base includes W2.1 (#314) and W5.1b (#308).

The README conflict retained the fork's existing command/security documentation. The serve-argument conflict retained stdin/file inputs, deletion behavior and the absence of the deferred A2A flag and key-printing command. Only the refusal flag's import and handler branch change `serve-command.ts`; key cleanup, bootstrap and dotenv behavior owned by #316 are untouched.

Each client receives a new named `atag_` token through its integration's secret environment variable. The existing protected registry stores a digest with the launch PID, process start time and target serve PID. Only the six fixed compatibility route entries are authorized. Process identity is checked even when the registry is cached. The digest incorporates the binding, so an older server sharing the same registry cannot treat this bearer as an ordinary member. Capability negotiation also prevents launch from reusing a legacy server.

Normal completion, child startup errors, synchronous spawn failures and forwarded parent signals revoke the token. The exit handler provides another cleanup opportunity. An uncatchable kill cannot execute JavaScript cleanup: the leftover digest fails authentication once the launch process is gone, and the person may remove its named entry. Registry edits retain the existing owner-only storage and locking; bounded cleanup retries do not bypass a lock or overwrite an unreadable registry. Process identity unavailable on a host fails closed.

Client environments reuse `cliChildEnv` without a subscription-token exception, then exclude credential-helper/cloud secrets and aliases too. A new server receives the owner key through stdin on POSIX and removes owner-valued environment aliases. On Windows it uses serve's existing explicit owner environment ingress: main's stdin reader cannot reserve POSIX fd 0 there (the required suite reproduces six related failures on main). The Windows server's initial OS environment carries its own key; neither the client nor its descendants receive it. This adaptation avoids changing the key reader/cleanup reserved to W5.2. Provider credentials needed by the server remain available to that runtime. Windows client shims use the fork's existing bounded command-line resolver; no `src/llm` implementation is changed.

The launch-owned server immediately refuses invisible approval prompts. A late `always` decision neither approves nor persists a rule. Reused current servers retain their configuration. The only shell classification change is the `launch` verb in W5.1b's existing `rules-config-import.ts` extension; shell and verify implementations, credential parsers, session search/picker and LLM files are untouched. No #260/#261 surface is enabled.

## Regression evidence

The initial security tests were committed before the upstream imports. Their post-import, pre-adaptation run reports 14 failing security assertions: dedicated credentials/environment (three integrations), cleanup (three child outcomes), tool-child refusal, masking, loopback-only probes, binding persistence, process death/identity changes, target server binding and route minimization. The credential-store tests stub ACL application to isolate these behaviors; they do not claim to validate Windows ACLs. The existing ACL tests remain in the required suite.

Additional red-first runs demonstrate seven missing one-shot/legacy-server checks, one legacy shared-registry digest failure, one Windows shim expanding a token into argv, and one owner-valued alias inherited by a newly started server. The Windows test uses an actual temporary batch shim and Node process; the descendant environment test also uses real processes.

Real HTTP requests with a bound launch credential retain B1 and egress refusal before execution, read-scope consent, named input-file replacement protection and incognito visibility. Private-chat creation remains forbidden to named callers, and owner private chats remain hidden. These guard-preservation tests require no changes to runtime/tool enforcement.

All nine added test files, including the four upstream test files, are whole-file critical checks through `externalCriticalFiles` in the Windows gate. No test is quarantined or deferred by this change. Environment filtering does not confine the client's OS file access; the marker is not authenticated parent identity. See the [launch contract](../../src/cli/README.md#launch-another-coding-cli).

## Verification

`npm ci`, lint, imports, test typecheck (666 existing diagnostics, zero new errors) and documentation checks pass. The final focused run passes all 66 tests, including a real Windows server startup, real client/descendant processes and the batch-shim regression. The required suite reports 4,345 passed, 30 failed and 34 skipped. An independent main checkout reproduces every failure name; the complete suite is not green. The focused run covers the final Windows ingress adaptation added after the extended suite began. No allowance, quarantine or timeout was added.

Machine-readable results, including the required suite and a main comparison, are recorded in [w151-verification.json](w151-verification.json).
