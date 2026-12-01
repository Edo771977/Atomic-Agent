# W5.1b: review corrections

Status: current
Owner: docs/reviews/

PR #308 remains independent of #307. The first correction round merged fork main d9a07c0165e970f71e31d9c30573d8fc077af497. Origin is Edo771977/Atomic-Agent; upstream is AtomicBot-ai/atomic-agent. Original upstream commits retain individual cherry-pick -x provenance. Correction commits use the author's GitHub noreply address. The [first-round verification record](w51b-review-corrections.json) maps each earlier point to its commit and observed RED assertions.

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

## Second correction round

This round merges main eba996c77301eebe7c9592f6969fc4497566edc9 and remains independently safe before #307. No secret-value/OAuth API, facts import or branch-owned change to chat-export, the shared masker or agent-profiles is added.

| Point | Commit | Observed RED before correction |
| --- | --- | --- |
| 1. Standalone verify consent | 70e026d00 | verify-import-consent.test.ts: all 24 cases failed before correction, including argv/shell and requested marker removal at levels 1/5. |
| 2. Indirect CLI and environment resets | 9c136354b | config-import-variants.test.ts: 23 initial failures; separate supplements reproduced five reset cases, one shell/environment-spec case, six env option-boundary cases and two Windows reset cases before their changes. |
| 3. Subscription headless auth | 66c137e02 | subscription-token-env.test.ts: the own-Claude-token case failed; two exclusion controls already passed. |
| 4. Local URLs | 12b13721d | import-local-destinations.test.ts: four legal-local cases failed; four userinfo/lookalike controls passed. |
| 5. Disabled stdio report | 263ebdfd5 | Atomic Agent, Claude Code and Oh My Pi report assertions: three failures before correction. |
| 6. Skill/cron documentation | f4b65a5f4 | import-executable-boundaries-doc.test.ts: one contract failure before documentation was added. |

Verify preserves requireExplicitDecision for the credential rule family in both authorization paths and keeps a direct import classification ahead of a generic environment danger (hard refusals still win). The dispatcher is a stub in all new consent fixtures. Allow/always cannot dispatch before a decision or create a standing rule. Marker-removal probes retain the actual shell-line boundary rather than wrapping it as an opaque argv word.

Both classifiers recognize version-qualified package invocations, Node cli/index.js, calculated CLI verbs and list-supplied verbs. Environment reset/unset before the CLI is one-shot as well, including the tested exec/export/PowerShell and Windows set/cmd removal forms; credential-only env option parsing also covers recognized ignore-environment abbreviations, combined short flags and split-string contents. Executable spelling is normalized; the CLI dispatcher is case-sensitive for its subcommands, so unsupported uppercase IMPORT is not claimed as a runnable import. Printed xargs data remains data.

Trusted adapter identity flows through status, completion and streaming. Only Claude receives its own CLAUDE_CODE_OAUTH_TOKEN; Codex, unspecified executables and key helpers never receive that exception. Explicit billing exclusions and configured provider credential references remain stronger. Local imported llama-server url and compatible baseUrl retain only the tested literal loopback destinations, never userinfo or dotted/lookalike localhost names; credential-variable admission remains independently restricted.

MCP reports communicate disabled stdio state using fixed text, without commands or credentials. The import README now explicitly states that skill scripts are copied without execution or sanitization; cron is opt-in, retained schedules can later start work, and the provider sanitizer does not rewrite task instructions. [Second-round verification](w51b-review2.json) records final suites and the exact-main comparison without replacing the historical runs.

Second-round final results: npm ci, lint, imports:check, typecheck:tests and docs:check pass. Test typing retains main's 666 explicit diagnostics without new allowances. Focused: 188 passed, including all 11 deferred-API absence assertions; the separate subscription CLI/helper suite passes 200 (non-additive counts). Required suite: 10,281 passed, 15 failed, 204 skipped. Every failed file/name pair reproduces on main eba996c77, with zero additional assertions or collection failures. Nine pre-existing classification expectations now explicitly pin the stronger one-shot rule; other opaque-origin cases retain the original rule. Intermediate runs, including the first six expectation mismatches, remain in the verification record. The suite is not wholly green.

The [independent personal comparison](w51b-review2-personal-parity.json) uses the same B1 harness with its working directory and bundled sources set to this branch. It records 348 analyses, 4,176 saved-rule matcher decisions and 303 structural comparisons without policy, with no differences within that limited comparison, and identical hashes for all 31 transitive personal-parser/ApprovalGate sources. This does not establish parity of complete tool authorization: the review identifies seven intentional differences from main for marker removal before `atag run` at level 5. Those invocations require an explicit one-shot decision instead of automatic approval at full trust. The command guard and its requireExplicitDecision handoff are outside the parser/matcher-only comparison, even when parser and ApprovalGate source hashes match. The harness does not load #307 production code or claim a new local run of the review's separate 7,287-decision corpus.
