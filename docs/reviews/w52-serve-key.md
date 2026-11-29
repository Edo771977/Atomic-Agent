# W5.2: serve key masking and inheritance

Status: current
Owner: docs/reviews/

Issue #233; base `eba996c77301eebe7c9592f6969fc4497566edc9`. Origin is the Edo771977/Atomic-Agent fork; upstream is AtomicBot-ai/atomic-agent. This branch is independent of W14.2.

## Import and fork adaptations

Upstream `218eec01e1319bed44bdb3e4c7827c67db0ef389` and `c65ff7193bcec7e003f50df30d0bfe36a8362529` were each imported with `git cherry-pick -x` in their own commit. The fork already removed the parent variable and had a releasable registration in `runtime-known-secrets.ts` (#190). The port routes that existing API through the low-level process registry instead of keeping two registries or replacing concurrent server registrations by label. Registration is released after shutdown, including failed boot.

Conflicts in serve preserve stdin/file validation, no key printing, the child refusal, early environment deletion and the existing runtime shutdown path. The upstream permanent-registration tests are covered by the fork's lifetime tests instead. The runtime catalog keeps its existing extracted `runtimeKnownSecrets` API; the imported catalog sentinel verifies the shared set. The step conflict preserves the fork's details projection rather than importing the unrelated MCP App page feature. Existing settings/environment/HTTP documentation and mandatory authentication are retained; the OS-limit clarification is added to the owning guides. No source in the user's excluded areas is changed.

The compressor masks the active serve key before cuts, including terminal results and the transient full output that cloud mode can promote. Step persistence masks nested details. Structured logs mask all sinks and traces mask emitted fields, including prompts, completions and arguments. This guarantee is for the registered ingress key; local traces can still contain other sensitive data.

## Tests before code

The initial 22-test ingress matrix used environment, file and stdin keys. Twelve failures exposed compression, logs, trace text and nested step persistence. Export/report and parent-removal controls already passed on the fork. A replay of only the old step-commit implementation produced three explicit sentinel leaks in `latestResult.details`, then passed after restoring the adaptation. Tests use synthetic opaque keys with no vendor shape. Unit file validation uses an ACL seam; the separate startup test uses real Windows ACLs and no runtime mock.

Three real Node processes boot `serve` on an ephemeral loopback port. Each checks 401 without a bearer, 200 with the sentinel bearer, absence from parent `process.env`, and real ordinary/shell/MCP-environment children, a real provider key helper and a worker thread. All three ingress modes pass. The Windows test fixture removes the inherited PowerShell 7 module path so the production Windows PowerShell ACL check can load its own security module.

The real stdin launch first failed with `could not reserve descriptor 0`. Windows does not return descriptor zero from `openSync(NUL)` after destroying stdin; the POSIX-only reservation was rejecting an already consumed valid key. Windows now closes the credential pipe without that POSIX reservation. The POSIX branch remains in place. This additional correction is covered by the real startup regression.

Removing `ATOMIC_AGENT_API_KEY` stops later inheritance. `unsetenv` does not erase the original OS environment block (for example `/proc/<pid>/environ` or `ps eww`) and cannot revoke a key already inherited by another process. The #235 owner-authorization boundary remains unresolved. Prefer stdin or an owner-only file with the variable absent.

## Verification

The [verification record](w52-verification.json) records checks and baseline comparisons. The requested full selection is run without exclusions; failures are reported rather than relabelled as passing. `src/cli/serve-command.ts` overlaps open #314; origin/main is merged immediately before publication and this overlap is disclosed in the PR. The branch does not modify sidecar or runtime-lifecycle sources.

Final selection: **10,083 passed, 23 failed, 47 skipped**. All 23 failing names reproduce on clean main in the same eight files (90 passed, 23 failed, 5 skipped in that comparison). Masking/tracing final selection: **167 passed, 0 failed, 3 skipped**; real startup and stdin reader: **6 passed**; existing shell/MCP environment filters: **22 passed**. npm ci and all four required static/documentation checks pass, with 666 existing type-debt diagnostics and no new errors. Word/PDF assertions inspect the uncompressed document XML/page streams, not only compressed container bytes.

The final boundary audit also checked `StepOutcome.toolResults`, beyond the persisted session copy. Its nested details leaked the sentinel in all three ingress modes before the final correction. Compression now projects those details through the shared masker before returning the live result. **520 affected compressor/step/trace tests pass, 0 fail and 3 are skipped** after this correction. The complete-selection figures above precede that last assertion/fix; a second final complete selection is not claimed.
