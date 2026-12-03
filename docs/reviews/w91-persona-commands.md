# W9.1: defer project and profile slash commands (#1814)

Status: current
Owner: docs/reviews/

Wave B follow-up of [fork issue #233](https://github.com/Edo771977/Atomic-Agent/issues/233). Base: `origin/main` at `24dc432ad6809a9ee18ebb9526658cceff90b22f` (the exact base is also recorded in the PR). Origin was verified as `https://github.com/Edo771977/Atomic-Agent.git`, upstream as `https://github.com/AtomicBot-ai/atomic-agent.git`, fetched on 28 November 2026. W8.1 and this branch start independently from the same base; neither depends on the other's changes.

No production code or dependency is changed. The candidate is unsafe under the requested content-specific trust rule. Existing project trust is intentionally by item name, with documented edit trade-offs in [project trust](../../src/skills/docs/project-trust.md); it cannot stand in for this new command-content decision. The originally requested `docs/project-trust.md` lives at that canonical source-owned location in this fork.

The results below describe the historical #312 candidate. The W9.1 follow-up uses an individual TUI snapshot. [Current behavior and limits](../../src/plugins/docs/user-commands.md).

## Audited chain and reproduced failures

Tests were written before the import. The [candidate test patch](w91-candidate-tests.patch) first fails to load the absent module on main; that is an absence result, not a successful behavioral security assertion. In the dedicated audit branch, all three upstream commits were imported individually with `git cherry-pick -x`:

| Source | Audit cherry-pick |
| --- | --- |
| `0fcfea0cc624354ebc77775ca498988998553d8d` | `6c4cc2997` |
| `7dd34121966f6ffffbc7c04c3014e450dcfea35f` | `f2ee24b28` |
| `6ec3a8247331d03b9b7585863afac97081a95649` | `8dc2bd404` |

There were no conflicts. The candidate commits are retained only in an unpublished audit branch. They are absent from the delivered deferral branch, which was created again from `origin/main` rather than stacked on W8.1.

[Named results](w91-candidate-results.json): **12 adversarial assertions, 6 passed and 6 failed**. The 13 upstream plugin/TUI command tests pass too (25 total: 19 passed, 6 failed). Failed assertions:

1. A real `isProjectFolderTrusted` record for an unrelated skill enables an unseen, malicious project command and changes the command list. This fork's helper requires a trusted skill; trusting only AGENTS.md does **not** count, despite the broader upstream documentation wording. The demonstrated failure uses a skill, not an instruction-only record.
2. Editing the file after it was listed changes the rendered body immediately, without a fingerprint or renewed confirmation. The replacement asks to grant approval level 5. The test proves delivery of unreviewed prompt text, **not** that the runtime actually grants it that level.
3. The changed file also remains in the command list rather than returning to pending.
4. A project command wins over a same-name profile command. The palette helper preserves that project-first order. Builtin name and alias collisions have separate positive controls and are not claimed broken.
5. A linked project commands root is traversed outside its folder.
6. A linked profile commands root is traversed outside its folder as well. Both tests ran on Windows using real directory junctions; these cases were not skipped. Entries below a root are checked using Dirent and nested linked directories are skipped, but the root itself is opened directly.

Positive controls cover no-trust absence, nested-directory links, profile byte/count/name bounds, direct traversal/absolute command lookups, builtin names/aliases, and file mentions escaping with `..` or absolute paths. The shell-syntax control renders only text and verifies no synthetic marker file is created; `allowed-tools`/model frontmatter never creates a grant in that renderer. It does not prove arbitrary model behavior or complete dispatch protection.

## Why defer

The existing [#201 learning decision](../../docs/plans/reviewed-skill-learning.md) uses a fresh complete preview, a one-use TUI challenge, session/project binding, content fingerprint and child-process refusal. #1814 adds only a project-wide boolean and live rereads. A safe adaptation needs its own bounded, protected, content-specific command inventory and decision lifecycle, plus race-safe invocation. Removing a few names or adding prompt wording does not supply that authority. This is a separate approval feature, not a safe narrow import of these three commits.

The [shipped absence regression](../../src/tui/skills/w91-user-commands-deferred.test.ts) calls the real orchestrator with command folders in all three locations and an unrelated trusted skill. It asserts an unchanged command list, failed expansion and absent loader. Those three assertions **fail with the candidate present**, while its catalog-identity control already passes. On the final branch all four pass. No assertion claims that an enabled implementation is safe.

## Reproduce in a disposable checkout

After `npm ci`, with the three upstream objects fetched as needed:

```sh
git apply docs/reviews/w91-candidate-tests.patch
npx vitest run src/plugins/w91-candidate.test.ts
git cherry-pick -x 0fcfea0cc624354ebc77775ca498988998553d8d
git cherry-pick -x 7dd34121966f6ffffbc7c04c3014e450dcfea35f
git cherry-pick -x 6ec3a8247331d03b9b7585863afac97081a95649
npx vitest run src/plugins/w91-candidate.test.ts src/plugins/user-commands.test.ts src/tui/skills/user-command-slash.test.ts
npx vitest run src/tui/skills/w91-user-commands-deferred.test.ts
```

The candidate run intentionally fails the six security assertions, and the final absence run intentionally fails three assertions with candidate code installed. Fixtures use only disposable local files and junctions; no model, shell payload or remote request is executed. On a platform unable to create links, report the fixture error rather than claiming successful link containment.

## Requirements before reopening

| Boundary | Required implementation and test |
| --- | --- |
| Project/content trust | An unrelated trusted item grants nothing. TUI review identifies canonical folder, path and exact complete bytes; changes require a new decision and remain absent from the list. The agent/tool child cannot confirm or mutate the trust store. Test consent replay, switching chats/projects, revocation, restart and change between preview/render/read. |
| Profile priority and bounds | Profile commands are operator-owned but bounded by bytes, total admitted count, depth and names. Project commands cannot replace profile or builtin names; normalized aliases cannot capture builtin or profile identities. Test casing and nested-name collisions. |
| Paths | Reject traversal/absolute identities, outside file/directory/root symlinks and junctions; bind validation and bytes to one read to address replacement races. Test each commands root and ancestor separately. |
| Prompt injection and secrets | Frame imported/included data, neutralize delimiter escapes, use the shared secret detector and runtime-known credentials, and never treat allowed-tools/model/approval wording as authority. Test a malicious command and included file at the real submit seam. |
| B1, approval and dispatch | Exercise expanded prompts through public runTurn and the real tool dispatcher: organizational deny and ask, independent ordinary approval, read/input protections, cancellation, incognito and session ownership. A renderer-only test is insufficient. Keep all existing approval levels unchanged. |
| Stable prefix | Compare actual prompt-prefix bytes before/after listing and invocation in local/cloud modes; place command data in the user turn, with no catalog or policy grant. The existing catalog identity control is narrower than this required test. |

The final PR ran the requested installation, static checks and complete six-area suite: **11,555 passed, 19 failed, 17 skipped**, across 767 files. All 19 failure names reproduced in the 13 failing files on the exact detached base (144 passed, 19 failed, 1 skipped). The four absence regressions pass. Installation, lint, import boundaries and final docs checks pass. Test typechecking reports the same two step-executor TS2345 diagnostics on the exact base and branch; no allowance or quarantine is added. [Verification and named baseline comparison](w91-verification.json). The excluded concurrent-work areas receive no changes.
