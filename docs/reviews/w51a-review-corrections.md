# W5.1a: review corrections

Status: current
Owner: docs/reviews/

PR #307 remains independent of #308. Origin is Edo771977/Atomic-Agent and upstream is AtomicBot-ai/atomic-agent. The correction branch merges fork main d9a07c0165e970f71e31d9c30573d8fc077af497. The original upstream cherry-picks retain their individual -x provenance. New commits use the author's GitHub noreply address.

## Corrections and observed RED evidence

| Review point | Commit | Test written and run before the correction |
| --- | --- | --- |
| 1. Explicit verify.run decision | bcbcdfdc6 | verify-credential-consent.test.ts: 24 failing argv/shell, env/keychain cases at levels 1/5; two deny controls already passed. The whole runner is a stub: no credentials or process are accessed. |
| 2. Quoted wrappers and stdin/list executors | 895165bca | shell-credential-wrappers.test.ts: all 78 cases failed before the change, 26 forms at levels 1/3/5 through the real shell tool and ApprovalGate, with execution stubbed. |
| 3. Inline-language and file limits | 0ba3deb7f | credential-coverage-doc.test.ts: the README contract failed because inline-language limits were absent. The initial Git probe also failed but its overly strict classification expectation was corrected to require the existing generic hold; it is not counted as a repaired behavior. |
| 4. Printed text | 25ad9e05d | credential-text-data.test.ts: five negative cases failed before the change; seven controls already passed. Additional conservation cases cover disconnected pipelines, here-strings and real command substitutions inside echo/printf. |

The verify plan carries requireExplicitDecision in both argv and shell authorization paths. Saved allow never substitutes for a pending decision; an explicit always response consents to that invocation without writing a rule. B1 deny remains prior to prompting or execution. Credential classifications are shell_dangerous and oneShot, including level 5. The shell predicate uses the credential rule family, matching verify and the separate import PR.

Credential-only inspection preserves raw argv and quoted literal wrapper bodies. It covers env split-string, script, su, watch, tmux, parallel, script-reading shells fed literal pipes/here-strings/stdin modes, and incomplete or placeholder CLI invocations through xargs/parallel. Printed echo/printf arguments are data unless they feed a relevant executor; command substitutions still execute and are held. The scan never executes an input, reads script files or resolves arbitrary runtime values. Personal and organization policy parsers are reused without modifying their sources.

Python, Node, Perl, awk and Git alias languages are not interpreted by this credential classifier. Generic dangerous classification or B1 can still hold those calls. File indirections, including make and npm run, remain outside credential classification. The CLI README states these limits explicitly; #266 remains open.

## Conservation and verification

The existing ordinary-command, credential-specific B1 deny and deferred API absence tests remain in place. Secret-value and OAuth APIs from #260/#261 remain absent; no shared masker, chat-export or agent-profiles source is changed relative to merged main.

The reproducible [personal comparison](w51a-personal-parity.mjs) records 348 analyses, 4,176 actual saved-rule decisions without policy and 303 POSIX/cmd/PowerShell comparisons, all unchanged. SHA-256 manifests cover all 31 transitive parser/ApprovalGate source modules and show no differences from the original main reference. The review's 7,287-decision corpus and 143-form corpus were not delivered as repository fixtures; those counts describe the earlier review, not a newly claimed local rerun. Existing integration forms and the added wrapper matrix exercise levels 1/3/5 with inert execution.

The [correction verification record](w51a-review-corrections.json) records observed RED assertions, mandatory checks, final suites and the comparison with merged main. The earlier [initial import review](w51a-secrets-approval.md) and its verification record remain historical evidence; their counts are not substituted for the correction run.

Final checks after main d9a07c016: lint, imports:check, typecheck:tests and docs:check pass. Test typing retains main's 666 explicit debt diagnostics with no new errors. The five focused correction/conservation files pass all 222 assertions; deferred-API absence passes all 11. The required suite passes 9,201, fails 15 and skips 202. All 15 failed file/name pairs reproduce on current main's Windows recheck; none are additional. The previous main union run is retained separately, including its transient skill CLI timeout, which passes in the isolated recheck. The broad suite is not wholly green.
