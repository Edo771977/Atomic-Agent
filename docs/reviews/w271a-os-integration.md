# W27.1a: OS provenance integration delta

Status: W3 discovery finding corrected locally; independent re-review and CI pending
Owner: src/cli/ and src/tui/

This continues the pre-reviewed `ac5125ab76eb44471dfbde46c036ae669e2f64b1` candidate. The independent pre-review found no findings in 123 focused cases plus 17 probes; it explicitly withheld approval for the missing OS integration. Its source/store/privacy/accounting evidence remains in [the original record](w271a-usage-breakdown.md). Replaying those tests during implementation is validation, not a new independent review or merge approval.

## Exact main integration

#351 was actually merged as `57eebabc70afe3e45b37de3074aebcb44df86a3d`, reviewed head `43fa773bf3ce55ded212f7555182363046a72dc2`. Before modifying production, fetch and merge-tree against that exact main reported no conflicts. Normal merge `0dc8e584c7784211b49107172bb1b70d356a4ca5` integrated it once, preserving the union of guides and Windows registrations. No open branch was imported.

The coordinator subsequently identified `cda760854d5cf12b8052bf571763fe8ad2db87f4` containing #394. Explicit merge-base checks confirmed #351 is its ancestor. The next fetch had already advanced to `ea9fdf9cd73b7005b279a07552e85720db8d67af` containing #392; cda is its ancestor. That exact fetched main was inspected and merge-tree again reported no conflicts. Normal merge `532519f7e17a4e68ff380a0c0e36e9edf91a9e93` integrates the later main update. The two integrations reflect the coordinator's intervening base update, not repeated resolution of the original merge. There were no non-obvious production hunks to resolve.

## OS-bound global read

Behavior commit `1644301776d24bb2c984e262647aa5159be43480` replaces marker-only authorization with [usage-operator-context.ts](../../src/sandbox/usage-operator-context.ts). It reuses #351's actual process snapshot, registered-runner discovery, live start identity and platform containment checks. The production context factory accepts no registry directory, synthetic process table, PID or model-selected predicate.

Admission creates an opaque frozen object whose authority exists only in a private WeakMap and is bound to the current PID/start identity. A failed admission remains denied. JSON, object/prototype copies, bearer roles and model arguments cannot construct an admitted context. The compatibility marker is an extra hard refusal, never positive proof of an operator.

CLI captures its invocation context. The TUI host captures once at frontend construction and carries the context only through host callbacks, not reducer/model state or slash arguments. Missing TUI context denies. Both helpers recheck OS provenance before every global history/config/provider/projection read, including subsequent opens and refresh. Changed/missing identity, probe errors and real tool children refuse. One-shot consent does not participate in this authorization and cannot promote a child.

The OS meaning of operator remains #351's documented boundary: a process outside a registered tool execution under its platform guarantees. It is not proof of a physically present human or protection against arbitrary same-account code outside those guarantees. No new approval channel, bearer authority or weaker environment-based substitute is introduced.

HTTP remains separate: global usage requires the real authenticated serve owner key; all named roles including admin, launch and keyless listeners are denied before usage reads. No post-aggregation filtering is introduced. Store v2/migration, exact old-writer refusal, explicit owner/birth/privacy, projected labels, actual served model, reported dollars versus estimates and counterfactual local comparisons are unchanged by this delta.

## RED and native proof

Before production wiring, the new native test ran actual inert child processes under the #351 runner. An indirect detached env-cleared child and a child after one real one-shot approval each performed 12 global CLI/TUI reads across two opens. Both assertions failed. An unrelated operator while another real runner was live passed as the positive control. The RED JSON is retained in the local OS integration evidence directory.

After wiring, the same native cases deny before any injected history/provider/day read, with both opens refused and exactly one consent prompt in the consent case. Additional native-process fault injection admits an operator context, then makes the OS probe indeterminate: both helpers refuse before reads. Unit cases reject forged/cloned/missing contexts, stale start identity, denied-admission reuse and unavailable snapshots. The submit seam accepts identity only from the host callback context, ignoring a similarly named UI-state field.

The native fixture isolates discovery into a disposable directory while retaining real records, permissions, process enumeration and containment. Its loader redirect is test-only; production exposes no directory/probe injection API. Windows tests the orphaned detached child inside the actual Job. POSIX keeps the ancestor alive for the detached case; post-reparent setsid escape remains outside the documented macOS/fallback guarantee. No provider, external network or model is used. Consent transport is the existing local pipe/socket.

## Verification receipt and limits

At the first OS delta freeze, the focused run covered 41 files with one worker: 706 passed, one failed and one inherited Windows skip. All eight new native/context/submit cases passed. The 14 pre-review test files contributed 123 passing cases; replaying the byte-identical external probe source added 17 passes with no skips. Lint, import boundaries, test typecheck and documentation checks passed. These remain historical results; the follow-up discovery correction has its own receipt below.

The failure is `scoped-auth.test.ts`, “applies scope on registered routes and revokes the persisted token on the next request”: `cannot update the token registry`. The same test failed with that error in a separate clean checkout of exact #351 merge `57eebabc70afe3e45b37de3074aebcb44df86a3d`. Its test, token-store and Windows ACL files are byte-identical to the candidate. This gate remains failed. The separately reported skip is the unchanged POSIX permissions case in `tool-runner-registry.test.ts`. The old ac5125ab comparison against 8bf is historical, not the current baseline.

Commands, counts, exact ACL baseline, manifest multiset comparison and publication state are recorded in [the machine-readable receipt](w271a-os-integration-verification.json). Publication is held for the independent delta review requested by the coordinator.

## Map of author delta after ac5125ab

This map excludes unrelated hunks imported from main. The receipt contains exact zero-context hunk headers anchored to each full author commit; those commit-parent diffs avoid attributing upstream integrations to this change.

| Author change | Files / responsibility |
| --- | --- |
| `1644301776d24bb2c984e262647aa5159be43480` | `src/sandbox/usage-operator-context.ts`: new admission and fresh verification; CLI `usage-command.ts` and TUI `commands/usage-history-command.ts`: guard before reads; TUI `tui-command.ts`, `tui-app.tsx`, `submit-handler.ts`: capture, host-only dependency and forwarding. |
| Same commit, tests | `src/cli/usage-operator-native.test.ts`, `src/sandbox/usage-operator-context.test.ts`, `src/tui/usage-operator-submit.test.ts`: real child/consent/operator, opaque identity and submit seam; the existing CLI usage and TUI history format tests gain synthetic OS fixtures for their positive cases. |
| `93216a6e8b11352d4bdb6d676e6ef22ceff00e00` | Native test: indeterminate refresh and POSIX ancestor-lifetime fixture; `scripts/run-windows-core-tests.mjs`: the three new tests beside their relevant areas. |
| Final documentation receipt | CLI, sandbox, session and TUI guides; this review record and JSON; historical usage review status; only the W27 paragraph and W27.1a/#2051 triage rows. No production change. |

The 11 store/privacy/observer/inference/HTTP files enumerated in `pre_review_preserved` remain byte-identical to ac5125ab. The normal integrations bring #351 and later main changes without conflict; they do not amend that reviewed implementation. Source #2051 contains 37 files; the first OS delta freeze changed 64 files against the integrated base, including tests and guides.

New OS tests are registered beside the existing runtime-boundary tests; the TUI submit seam is beside usage tests. Every entry from merged main and the pre-reviewed usage candidate is preserved. No existing timeout, quarantine, exclusion or skip is added. No global suite, full CI, Linux/macOS local execution or independent delta-review result is claimed here. W27.2/#1884 → #2063 → #2109 stays analysis-only until #2051 merges.

## W3 discovery failure correction

Independent review of `006fc3f36e4d1fe435e58880ca3348efa9b4e02c` found W271A-OS-1 (P1): the unchanged #351 helper swallowed discovery `readdirSync` failures, so usage interpreted an ambiguous `undefined` result as verified operator provenance. A real Windows tool child with verified live start identity and Job membership, no marker and injected EACCES performed 12 global CLI/TUI reads. The finding concerns the new usage seam; it is not a claim that the old helper handled this fault safely.

Before production changes, two native regressions reproduced 12 reads instead of zero: that real tool child at admission, and an independently admitted operator after discovery became unreadable on subsequent opens. The fixture verifies the real containment proof, removal of the marker, the occurrence of injected enumeration failures and the positive operator admission before the refresh fault. Three contract regressions also failed for EACCES, EIO and ENOTDIR. Sandbox-only attempts could not query Win32_Process or complete the runner pipe and are retained as inconclusive environment evidence, not counted as the required RED. The successful native RED runs outside that sandbox with the actual OS checks.

Correction commit `9792ebc3e488630086fc853c21bc66784c977628` adds an opt-in `strictDiscovery` contract to the existing registry helper. It throws on initial enumeration errors other than ENOENT. Usage always requests it during admission and every validation, and its existing refusal path handles the error before history/config/projection I/O. Empty and uncreated directories still allow an ordinary operator. Other #351 callers omit the option and retain their previous behavior; no marker or one-shot consent exception was added. The production context factory still takes no arguments.

Only `src/sandbox/tool-runner-registry.ts` and `src/sandbox/usage-operator-context.ts` change production behavior. The native test and existing registry test cover the regression and compatibility; their existing manifest registrations remain unchanged. The 11 pre-reviewed core files remain byte-identical. Full commit/hunk map, fresh focused and static results, and validation replay of the frozen probes are in [the follow-up receipt](w271a-discovery-verification.json). The ACL FAIL and POSIX skip above remain distinct; neither is reclassified by the narrower follow-up run. No further merge, push, PR or taskboard implementation is part of this correction.

The follow-up run covered nine files with one worker: 59 passes, one timeout in the unrelated-operator control and the unchanged POSIX skip. The control timed out at its existing 45-second bound while static checks were also running, followed by a cleanup EPERM. Its isolated run passed in 11.7 seconds; a subsequent combined run of the ten OS/context/submit tests passed without skips after static checks finished. No timeout or exclusion was changed, and the original failed run is retained. The other six focused files contributed 50 passes plus the inherited POSIX skip. The exact 17 frozen probes and all four byte-identical W3 native counterprobes also passed against the correction commit. These are author validation replays, not an independent re-review or a new globally green gate; the exact57 ACL failure remains recorded separately.

The follow-up production hunk map is `tool-runner-registry.ts`: the optional contract and initial enumeration catch; `usage-operator-context.ts`: the mandatory strict call. Test hunks add two real-process admission/refresh cases with explicit native/fault controls, plus three strict-versus-legacy error cases and one empty/missing-directory control. No submit production hunk changes: its existing host-context forwarding reaches the same freshly checked helper. The receipt includes exact commit-parent hunk headers for all four code/test files. The final documentation-only commit updates this record, the sandbox contract and the follow-up receipt.
