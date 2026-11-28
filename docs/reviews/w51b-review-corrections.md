# W5.1b: review corrections

Status: current
Owner: docs/reviews/

PR #308 remains independent of #307 and merges fork main d9a07c0165e970f71e31d9c30573d8fc077af497. Origin is Edo771977/Atomic-Agent; upstream is AtomicBot-ai/atomic-agent. Original upstream commits retain individual cherry-pick -x provenance. Correction commits use the author's GitHub noreply address. The [verification record](w51b-review-corrections.json) maps each point to its final commit and observed RED assertions.

## Corrections and test-first evidence

| Point | Observed failure before production correction | Resulting behavior |
| --- | --- | --- |
| 1. Imported executables and vendor CLI environment | import-executable-fields.test.ts: four failed assertions | apiKeyCommand, subscriptionCli.binPath and subscriptionCli.extraArgs are discarded, never retained as a runnable candidate. cliChildEnv uses the same configured-name/value and provider credential filter as key helpers, before adapter billing exclusions. |
| 2. Operator boundary, secret variable admission, MCP | import-operator-boundary.test.ts, import-operator-only.test.ts and shell-import-consent.test.ts: seven failures; config-import-position.test.ts: four additional failures, two controls passed | A marked child cannot invoke import, even with --yes; refusal precedes configuration, environment or store writes. Only known credential variable names and account suffixes migrate. Runtime controls and arbitrary names are skipped. Imported stdio MCP entries arrive disabled. Shell import requires explicit one-shot consent even with saved allow. |
| 3. URL credentials in environment values | helper-url-credentials.test.ts: four failures, one clean-URL control passed | Both helper and vendor CLI environments exclude URL values with userinfo, including malformed URL-shaped values, while keeping clean proxy/database URLs. |
| 4. url destination alias | import-url-and-report.test.ts: failed before filtering | url receives destination checks; an unsafe destination withholds the provider, so removal cannot activate a default credential fallback. |
| 5. Source-path privacy | import-source-filename.test.ts: failed before filename-only guidance | Withholding guidance names only the source filename. This assertion was initially run in the same RED file as point 4, then split into its own test before the separate correction commit. |

Point 2 fixtures read saved config.json and .env to verify disabled MCP, removed executable fields and the credential-only allowlist. The subprocess fixture seeds both files and verifies identical bytes and directory contents after rejection, without leaking the sentinel. Shell fixtures use the real ApprovalGate and stub execution; literal wrapper/pipeline import is held and echo/printf data is not mistaken for invocation. Two old integration expectations were updated because they required the removed behavior: enabled imported stdio MCP and provider keys inherited by a CLI without an adapter strip list.

## Executable-field audit and boundaries

The copied provider configuration contains apiKeyCommand and subscriptionCli.binPath/extraArgs; all are removable and discarded. The remaining executable import is MCP stdio transport.command/args, whose structure is required to represent the server. Atomic Agent, Claude Code and Oh My Pi imports retain that structure with enabled false, requiring subsequent operator configuration. Other imported tool-call arguments are session transcript data and are not executed by import. Hermes executable plugin import remains deferred.

The CLI guard is independent of shell permission: a shell approval never clears ATOMIC_AGENT_TOOL_CHILD. NODE_OPTIONS, LD_*, DYLD_*, PATH and ATOMIC_AGENT_* cannot enter .env through secret migration. The helper environment filter drops known/configured credentials, their exact-value aliases, sensitive names and URL userinfo. It adds only the required child/policy metadata. This is defense in depth: an executable running with the user's OS permissions can still read the state directory .env file from disk. The LLM README states that limit.

Existing #222/#241 origin restrictions remain stronger than upstream. Unsafe destinations withhold entries instead of falling back to native keys; reports and errors expose no credential values or executable command text. There is no confirmation flag, automatic reactivation, facts import, secret-value API or OAuth store. #260/#261 and C3b remain deferred. Shared masker, chat-export and agent-profiles sources are untouched relative to merged main.

## Verification

The final focused correction run passes all 89 assertions, including 12 one-shot/allow/always/B1 checks at levels 1/3/5. The separate origin/MCP run passes 24. The earlier 45-assertion correction run, including both updated integration files and 11 deferred-API absence assertions, remains recorded; current main also passes all 11 absence assertions. These counts describe distinct runs and are not added together.

Final checks after main d9a07c016: lint, imports:check, typecheck:tests and docs:check pass, retaining main's 666 explicit test-type debt diagnostics with no new errors. The required suite passes 9,718, fails 15 and skips 188. All 15 failed file/name pairs reproduce on current main's Windows recheck, with no additional failures. The [verification record](w51b-review-corrections.json) preserves intermediate failures, final mandatory checks and the named comparison against merged main. Broad Windows failures are reported as failures, not silently relabeled as a green suite. The [initial import review](w51b-disarmed-import.md) remains historical evidence for the earlier import and fork adaptations.
