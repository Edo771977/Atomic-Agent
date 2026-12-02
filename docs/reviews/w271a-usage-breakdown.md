# W27.1a: local usage breakdown candidate

Status: historical implementation record for the pre-reviewed ac5125ab freeze. Current OS/integration delta: [w271a-os-integration](w271a-os-integration.md). Independent delta review and coordinated merge pending. This document records provenance and implementation evidence, not an independent review or approval. No source in this candidate counts as imported on main before merge.
Owner: src/session/ and src/runtime/

## Source map and scope

Base predecessor: #366, merge `9fa55658ff4ea210effb7dbac5fb0a3baf7cd4ff`, reviewed head `689e313173dbd5cbaea6da932ce549e476ce09e8`. Updated main `8bf309eb6119270e4efd685de31ab11af504e2eb` was integrated normally; confirm the exact base in the verification record.

Upstream [#2051](https://github.com/AtomicBot-ai/atomic-agent/pull/2051) has exactly these two source commits, in order, between merge `e08d79a375e76d7d9bc036112a2c2061b3876d86`'s first and second parents:

| Source S (40 hex) | Fork -x commit (40 hex) | Import/adaptation |
| --- | --- | --- |
| `68c51f77e335ac7ab5b2cfcc66f80dd7a14c838c` | `669441b9e263fe0c30a4f24a3cace0228c2b3a7b` | CLI flags, report/breakdown modules, HTTP route, runtime event hook, TUI submit/menu plumbing and source tests. Conflicts preserve #366's storage, accounting and privacy algorithms before tested adaptations. |
| `2f00cf1b6ff6e17d2ab0b38b2051363adb883e32` | `264535934e9e5c167efa2aad457ae00a24c77c95` | Plain colon in the CLI comment; applied separately. |

The upstream diff has **37 files**: CLI 4, HTTP 5, runtime 5, session 17, TUI 6. The conservative S1 import changes 31 files: the fork's six conflicting algorithm/guide files are retained before adaptation, rather than silently reverting #366. The pre-reviewed ac5125ab candidate has **54 files**: CLI 4, HTTP 7, runtime 10, session 21, TUI 7, docs 4 and manifest 1. Additional files are tests, a frozen test-only writer fixture, privacy/bounded projection helpers and documentation/manifest entries. Actual verification commands/results belong in the adjacent verification JSON. No provider, network pricing, telemetry, analytics, taskboard, C1e or subagent.run feature is introduced.

Before import, trailer/source-map and equivalent-port checks on main found neither S nor an implementation of #2051. Open-PR searches found no competing W27.1a port. Sources in other open PRs were not used as provenance or imported as a base.

## Fork adaptations and observed RED

| Point | Commit | Observed failure before implementation |
| --- | --- | --- |
| Preserve/migrate bounded history and privacy projection | `f3b32d7b9a1e4e13e5bc089d28a9ec9de0654cce` | `usage-history-v2.test.ts`: after the first breakdown write version remained 1; anonymous tool recording lacked the required owner contract. The added oversized project-input test then returned a hash instead of no-project. Existing #366 mutex/crash/fault tests remain. |
| Actual bills vs estimates and counterfactual report | `4aaa6f304e61d6b100f1d3264f3073e17eeb2c7e` | `usage-report-fork.test.ts` first failed because the retained daily report lacked exported window helpers; after restoring those helpers, project estimates were omitted and unknown comparison labels exposed embedded URLs/unbounded input. |
| Capture true owner metadata before inference | `730ac5b534703d67d40620bb35aae296a6562d20` | `usage-history-ownership.test.ts`: a real ordinary /btw source recorded the no-project aggregate instead of the source project. The test changes the folder during inference and distinguishes the auxiliary alias. |
| Owner-only global HTTP read | `3a14932eedbfc2e3895f808719975e5d880aa0f3` | `route-usage-owner.test.ts`: scope was read, named admin reached query handling (400 instead of 403), and an unauthenticated listener returned 200. Actual persisted-token auth/router/handler and two SSE transports are exercised; the fixture isolates native ACL application, which has its own existing native tests. |
| Safe optional tool observer | `f46f910e28574314a45265b29a0626d2e5f65e28` | `runtime-traces.test.ts`: callback received only tool/failed, losing actor identity and lifecycle. The new observer suite initially failed collection because its module did not yet exist; that collection failure is not presented as a behavioral failure of main. A real executeStep/ToolRegistry invocation then verifies the observation path. |
| Operator-only TUI global history | `cdc11424562724c4cdda909f0cc686bfa6d15634` | `usage-history-command.test.ts`: both defined tool-child markers (0 and 1) returned the global JSON report and read history. The domain guard now runs before history/config/metadata. |
| Retain 1-400 day limit in shared parser | `6db42891d849726bca78625976fd8b9572c6789b` | Existing `usage-command-boundaries.test.ts`: 1000000000 and 1e100 threw Invalid time value after the upstream parser import. They now return usage error before reading state. |
| Shallow-checkout migration oracle | `ea09524e62e9c151b9c5cb13e3997139508f1a72` | `usage-history-v2.test.ts`: removing access to historical git objects made the migration proof fail. A bundled copy of the exact shipped v1 writer (blob `a2ce23754615d9a2beda1a3053e01893a8ef0bf6`, normalized SHA-256 checked in the test) executes through unchanged mutex/I/O helpers; git is not called by the test. |
| Resolve the true owner exactly once | `7c5df778fa0eee42a0949d5603051f30adfe0a50` | New inference and tool-observer tests persisted a private direct owner's usage when a second ledger edge pointed to an ordinary chat. The gate now attaches its single resolved owner to a host-created permit, reused by both metadata consumers without a second ledger lookup. |

Before S1, the four new upstream report/args/HTTP/TUI suites failed collection because implementations were absent. This is explicitly separate from the behavioral RED evidence above. `bf69552f034af5f1afc4e585989811b68abe5fe0` fixes fixture types after the test-typecheck rejected six new diagnostics; no diagnostic allowance, timeout increase, quarantine or skip was added.

## Ownership and access matrix

| Caller/owner | Global report read | New completion/tool history |
| --- | --- | --- |
| Authenticated serve owner key | HTTP allowed | Only explicit known ordinary owner; same birth/privacy at admission and completion |
| Named admin | Denied before any usage reads | Token role never grants persistence authority |
| Named operator/member/viewer | Denied before any usage reads | Same restriction |
| Launch token | Denied; six-route whitelist unchanged | Same restriction |
| No authentication / unknown caller | Denied | Missing/unknown session excluded |
| Local operator CLI/TUI | Existing domain guard; OS provenance integration described below | No authority is accepted from a model callback |
| Incognito, deleted/recreated owner, forged auxiliary prefix | No new token access | Excluded, including first-turn/worker cases |

Global aggregates have no per-session consumption partitions. A set of session hashes cannot safely reconstruct them. No token/chat filter is applied after aggregation; nominated-token consumption would require a separately designed capture-time partition.

The real HTTP matrix covers four roles, valid/malformed query, ordinary/private/unknown session query, a live OS-bound launch token, persisted revocation, unauthenticated refusal and two live SSE streams. Existing stream privacy and revocation behavior is preserved. The loopback tests require execution outside this host sandbox: inside, connect failed with EACCES; that environmental failure is not counted as a product RED or a passing test.

## Storage, accounting and limits

Valid v1 histories migrate under the existing SQLite read/modify/rename transaction to v2 only on an acknowledged ordinary write. The shipped v1 writer rejects v2, so it cannot erase new sections. Invalid/future/unreadable/oversized files are preserved. Legacy unknown session/breakdown data stays null/absent. Reads/writes remain capped at 2 MiB, retention at 400 days, model rows at 100/day, combined model/project rows at 4000, project/billing rows at 200/day, tool names at 300/day and session hashes at 5000/day. Oldest whole days are pruned. Full quotas or faults can omit new data; these are best-effort aggregates, not billing statements.

The existing protected inventory covers usage-history.json and usage-history-write/. SQLite process-death release, bounded owned UUID temporary cleanup and post-rename acknowledgment remain unchanged. The configured 250 ms SQLite busy timeout is not an absolute wall-clock limit: opening/recovery, fsync, rename retries and other I/O add time. No age-based lock stealing or new synchronous waiting loop is introduced.

Reported dollars remain separate from estimated dollars. Zero-cost local/plan classification and paid gateway classification use the actually served model and verified pricing. Bill-only replies count; cache tokens are clamped to prompt tokens. No session seed, forwarded readout or resumed Fusion accounting event appends another completion. Project metadata is captured before inference from the actual owner, never an auxiliary alias. Existing direct Fusion recorder callbacks remain.

Project labels are opaque hash prefixes, session keys full SHA-256, and provider/model/tool labels pass the bounded shared privacy projection. Raw session IDs, folder basenames, paths, URLs, arguments, prompts and replies are not written. Hashes are neither authorization nor an anonymity guarantee. Unknown comparison labels are bounded/projected before display. Saved-by-local is an explicit counterfactual from the bundled snapshot, not an actual bill or observed saving.

Tool observation retains at most 128 actors and 256 slots per step. Only known registered names can be counted; admission captures a birth/privacy permit, conclusion rechecks it, and orphan/duplicate/terminal/late results are omitted. Reporting failure cannot stop event routing or execute/approve anything. Unowned calls and incognito never create/open history through the runtime observer.

## #351 overlap at the historical pre-review freeze

Initially inspected #351 at `abe8b44f8294fbb548d86e1f36cd262a630dc651`; refreshed metadata, changed-file inventory and CLI patch at `6ddce8acf0f07616b6ecb1dd65022c24d48be57e` (still open). The actual production overlap is CLI index: only the usage description here, versus the pre-dispatch OS guard there. Shared guides and the Windows manifest need ordinary merge reconciliation. #351's runtime-tool-catalog.test.ts changes an assertion message; W27.1a does not modify that file relative to main. No functional tool-observer seam overlaps runtime-traces, runtime-inference or the privacy helper. The reserved barrier implementation is neither copied nor redesigned, and no unmerged #351 branch is imported.

At ac5125ab only the marker/domain refusal was implemented; that freeze did not establish OS provenance. #351 is now merged and the explicit OS-context delta supersedes this historical limit; see [current integration evidence](w271a-os-integration.md). Same-account arbitrary code and external service escape limits remain those of the fork's existing boundaries.

Tracking is already reserved centrally in issue #233 comment 7309021783. The redundant author comment was rejected by automatic approval review and was not retried through another channel. No publication or independent review is claimed here. W27.2/#1884, W27.2a/#2063 and W27.2b/#2109 remain untouched until this predecessor merges.

## Verification

Commands/results, actual file counts and remaining gates are recorded in [the verification record](w271a-usage-breakdown-verification.json). New whole-file tests are inserted beside the existing usage/session group in the Windows manifest, preserving every entry from updated main. No full CI, Linux/macOS, live-provider, native ACL matrix or independent-review pass is implied by local Windows checks.

`de1d667d537ee9263eb1a8e97dfd55f9897328f4` adds a full bootstrap/runtime-loop/filesystem-tool/HTTP-read fixture: one ordinary tool result is recorded, and a private turn leaves the history bytes unchanged. The test-only inference override intentionally bypasses the provider fallback recorder and is not claimed to generate billed completion history; that recorder is covered by the real fallback seam tests.

Historical ac5125ab local Windows run: **666 passed, 1 failed, 0 skipped across 35 files**. The failing persisted-token case in scoped-auth.test.ts fails identically on a separate unchanged main checkout at `8bf309eb6119270e4efd685de31ab11af504e2eb`: cannot update the token registry. The test, token store and Windows ACL helper are byte-identical to that baseline. An inert native probe reports restriction success but owner-only verification false. This gate remains failed; no ACL production change, skip, quarantine, exclusion or timeout increase hides it. An earlier crash-recovery timing failure passed both the targeted rerun and final same-suite run at the original 500 ms threshold.

Lint, imports:check, typecheck:tests and docs:check pass on the final implementation. Import boundaries report zero cycles/exceptions; the 665 explicit test-type debts are unchanged. Manifest multiset comparison preserves all 88 external critical, 219 critical and 120 supplemental baseline entries and adds exactly nine supplemental usage tests near their existing group. Those were the historical freeze limits. Pre-review of ac5125ab subsequently passed 123 focused cases and 17 independent probes; it was not final publication approval. Current OS delta, exact-baseline ACL comparison and publication state are recorded separately.
