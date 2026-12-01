# W10.2b: repair notice on the server-template path

Status: current
Owner: src/agent/

Base: `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`, including W10.2/#339.
Tracking: [#233](https://github.com/Edo771977/Atomic-Agent/issues/233).

Upstream [#1947](https://github.com/AtomicBot-ai/atomic-agent/pull/1947), merge `70e194ac0d39e855a2070f646189a8650f1ae217`, contains one first-parent source commit: `613b1f7ec640b7e32ec0a9d7ecd0b2af38c820d5`. It is applied with `git cherry-pick -x`, adapted to the fork. The trailer records provenance of a **partial port**, not an assertion that all seven upstream files were imported.

Only the repair change and its tests are imported. The notice is appended to `chat.user`, which a server-template grammar link actually renders; the stable system prefix, prefix hash and template thinking switch remain unchanged. The fork's `prepareForLink` can rebuild all prompt shapes just before admission, so it is wrapped once: the original rebuild still selects policy, workspace, window and schema, and its returned flat/native/chat strings receive the transport-appropriate notice. No rebuild or inference is added eagerly.

The parser, W10.2 complete-value proof, reply fallback, continuation rewriter, dispatch admission and retry count are untouched. Notice text is not parsed as a completion. In execution fixtures an ordinary repaired prose answer is delivered exactly, an embedded JSON call produces the existing neutral reply without work dispatch, and a complete repaired call runs exactly once. Every fixture uses an inert registry/provider and a spy on dispatch; no network tool or paid inference runs.

The analytics part is deliberately omitted: `src/agent/turn/empty-completion-recovery.ts`, `src/error-reporting/error-reporter.ts`, `repeated-empty-answer.ts`, its test and the analytics README change remain as on the fork base. Reporting suppression belongs to W31, as required by the triage. The associated INT `0f185e733f1d213408d8459e8f064deba705de3b` only separates the deferred README paragraph and adds no required repair behavior; it is not imported here.

Tests precede production changes. On the clean base the initial four upstream template assertions plus two fork rebuild cases and three execution cases yield **7 FAIL / 2 PASS**. Applying only the upstream repair hunk leaves the two rebuild cases failing (**2 FAIL / 7 PASS**), demonstrating the necessary fork adaptation. After the adaptation those nine cases pass; two further Qwen/Gemma guards verify template thinking, cancellation signal, budget owner and repair/output caps without changing their policy. That first template/execution set has **11 PASS**. Existing W10.2 admission and batch-repair tests also pass in the focused check. No new type-debt allowance or quarantine is added.

Independent Codex review of `f990f26f28b20906173f65fdd38d6c38c5f29e40` found one capacity defect after the reshape: the original rebuild admitted its base prompt before the notice. In a real `prepareStepInference` → `prepareStepRepair` → `completeOnLink` fixture, a window of 4,174 tokens admitted 2,126 input + 1,024 reply + 1,024 safety, but the added notice required 4,273 tokens and still reached the inert provider. The reviewer also passed 124 focused tests and 72 profile/template/thinking/transport combinations. This intermediate SHA is not the final review verdict.

The regression tests fail before the correction for both rebuilt and direct requests (**2 FAIL / 9 PASS** across the relevant files). The finished repair is now checked against the actual schemas, declared reply reserve and known window before sending. With a rebuild the check waits until that link selected its context; without one it checks the finished direct request. It neither drops content nor widens a reserve or window. The real tight-window fixture now rejects before any physical send; a fitting repair sends once with the same cap and signal. The template/execution/capacity set has **14 PASS** after the correction.

W10.3 (#1862/#1879) starts only after this prerequisite is merged; W10.3a (#1981) follows its merge. The W10.3 inert test preparation is retained on its separate branch, not included in this port.
