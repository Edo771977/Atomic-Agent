# W18.1a: Office file frames from completed builtin writes

Status: current
Owner: docs/reviews/

This is the implementation receipt for #233, not an independent review verdict.
Only upstream #1976 is included. W18.1b #2070 and W18.1c #2071 have not started;
each waits for the preceding slice's independent review and coordinated merge.

## Source and base

The dedicated `codex/w181a-office-frames-1976-20261201` checkout starts at
`origin/main` `0cdfefb8f52964ebfc5a7312e4becd3c317c7add`, the normal merge of
#364. Origin is `https://github.com/Edo771977/Atomic-Agent.git`; upstream is
`https://github.com/AtomicBot-ai/atomic-agent.git`. No matching reachable trailer
or open port was found. [Reservation](https://github.com/Edo771977/Atomic-Agent/issues/233#issuecomment-7308974268).

Upstream merge `1ef08f6bafe1fff114621dea1206b86267bc52f1` has first parent
`0eb4ea83a18a53b29b7022fe7787dadfd9b4d67b` and one source commit:

| Source S | Fork commit | Treatment |
| --- | --- | --- |
| `0b66290e5b1eb6e274b5153e10fab84d3def85b0` | `4070b6b7230ccc6575e610306837d4bea425cd14` | Actual `git cherry-pick -x`, source author preserved, noreply committer |

The source and merge deltas have the same patch ID
`d87a79a9a24773c79872e803a9959192c46084e0`. The security adaptation is separate
from this source commit. All eight source areas are accounted for:

| Source file | Fork treatment |
| --- | --- |
| `src/http/office-file-frame.ts` | Closed projection requires a request-owned publication receipt; plain result details cannot attest a write |
| `src/http/office-file-frame.test.ts` | Retains the three source cases, with explicit receipt setup; real writers and real HTTP are checked separately |
| `src/http/openai-chat-completions.ts` | Same opt-in extension frame, owning scope and fresh auth/visibility/birth checks; Office text masked before clipping |
| `src/tools/os/office/docx-tool.ts` | Source change field plus receipt attached only after `commitOfficeFile` succeeds |
| `src/tools/os/office/xlsx-tool.ts` | Create/write/chart receipts after commit; the read branch has none |
| `src/tools/os/pptx/write-pptx-tool.ts` | Change field and post-publication receipt only; #364 publication, signal checks and temporary ownership retained |
| `src/tools/os/office/office-change-details.test.ts` | Source cases retained; additional real DOCX/XLSX/PPTX publication and JSON-copy controls |
| `src/tools/os/README.md` | Kept fork's richer paragraph in the pick conflict; equivalent metadata documentation added in the adaptation |

Pick conflicts were limited to HTTP imports/frame context and the OS README.
The fork's budget stop line and existing README content were preserved. Upstream
context mentioning `diffstatsFrame`/`mcpAppFrame` was not introduced as an extra
feature. No source other than #1976 was picked.

## Tests before code

| Observation before the relevant code | Correction/control |
| --- | --- |
| On main: all three source writer tests failed because `change` was absent; the HTTP source test could not collect because its mapper did not exist | After the source pick: all six source tests passed |
| With only the source pick: three forged successful results, one per builtin name, produced file metadata | Mapper now accepts only an opaque completed-publication receipt from this request and invocation |
| New receipt suite initially could not collect because the capability module did not exist | This is a collection RED, not represented as a behavioral failure of main |
| Real HTTP with a synthetic registered secret filename: `office_file` was withheld but the progress label still leaked the name | Office args/text are masked before label/summary clipping; unrepresentable secret paths remain omitted |
| Receipt suite: two failures for reuse of a step/call slot and replay after reporting an attested result as failed | Invocation generation replaces the old token; the first matching outcome retires it, including failed/denied/cancelled outcomes |

The HTTP fixtures refuse outbound fetches to any host other than loopback.
Model responses, documents and token identities are inert. No real provider or
personal state is needed. Tests use one worker. A birth-reuse fixture explicitly
deletes and recreates the row with `withNewSessionBirth`; an ordinary save is
already refused by the store and is not presented as a production regression.

## Ownership and projection

The scope is passed explicitly through runtime runTurn, loop, step, batch and
the builtin invocation's ToolContext. It adds no global session map, async-local
ambient capability, provider request field or caller-controlled tool argument.
The existing FIFO and batch late-result/cancellation rules remain in force.
Independent worker sessions cannot borrow a parent session's receipt.

Only successful builtin writers call `recordOfficePublication`, after real IO.
The receipt holds the actual absolute publication path and created/updated
outcome, never a summary or input argument projection. An enumerable private
Symbol carries an empty opaque token across result spreads and masking wrappers;
receipt data stay in the scope's WeakMap. JSON, disk and logs cannot serialize
this authority. The compressor's non-enumerable full output is retained.

Each receipt is bound to the owning request scope, session, invocation generation,
step, batch position, tool and live signal. HTTP additionally checks the stored
chat's original birth, current named-token visibility, listener authorization and
serve egress on use. A legacy chat with no verifiable birth gets no file metadata.
End-of-turn closes the scope and releases its receipts; cancellation, revocation,
replacement birth, failed/denied outcomes and late callbacks cannot emit a card.

The projection contains only `path` and `change`. Paths must be absolute,
well-formed UTF-8, free of controls and at most 4096 UTF-8 bytes. The existing
masker runs with current known secrets before transmission. If masking changes
the path, or representation/authorization fails, the metadata is omitted rather
than inventing a redacted target. Names are serialized as JSON data.

Creating this frame reads no file, grants no access and establishes no content
trust. No route, role, owner capability or launch authority is added. Launch
retains its six routes and existing liveness/revocation checks. Ordinary
`/api/events`, non-stream completions and requests without extension opt-in receive
no file metadata. Existing read scope/taint, input protection, restore copies,
Privacy Shield and the distinction between cost and privacy from #366 remain.

## Review surface and compatibility

The eight open PRs were inspected by exact changed-filename inventory. #375
shares loop/step contracts, orchestration, HTTP and docs; #374 shares ToolContext.
#351 shares README/manifest paths only with this adaptation, not its CLI,
sandbox or consent implementation. #368, #367, #357, #376 and #377 share docs
and/or manifest paths. Other series' entries are retained, and new Windows
whole-file tests are adjacent to the HTTP/Office group, not prepended to the
supplemental list. Final base/head and actual merge-tree checks belong in the PR.

Main `8bf309eb6119270e4efd685de31ab11af504e2eb` was integrated once, without
conflicts, in `e3067a95166450795cbf27a6ce3a9e3e15f4efa0` after adaptation
`b7d426652b20df06e51ba88733def68c716fe283`. This retains #375's loop handling,
#374's guest field and #357's registrations. The final manifest is exactly
main's multiset plus the five Office test files; no entry or multiplicity was
dropped. The protected PPTX block from the first signal check through actual
publication/restore is byte-identical to #364 (SHA-256
`0d90c35785546d97459980f36ddd4aff5ce0fca5529e86decd1ae20b18a77014`).
The complete `office-write.ts` helper is also unchanged.

A later open-PR inventory found production overlap with #380
`e7703fb6cfa166bc0a061820ca55af61b0d17056`, #379
`4032ce3f60755dc8100131960c5cffa3bc6cc432`, and updated #368
`11c1344e159e6bff0e7b946288637120b903682b`. The first two merge trees were
clean. #368 had one declaration-placement conflict: both branches inserted a
field at the start of ToolContext. Moving only the Office field beside `signal`
preserves guest, #368's masker and the Office capability. ES2022 transpilation
before/after is byte-identical (emitted JS SHA-256
`8a3bbc14d03683e4851b4ff174087215d5819bb0c49a2b73230538f6b2dd0926`).
Final tree checks are recorded in the PR. Updated #351
`6ddce8acf0f07616b6ecb1dd65022c24d48be57e` also merges cleanly; its CLI barrier
is not copied. #378/#381/#382 share documentation/manifest paths only, and
#383 has no overlapping file.

No filesystem guarantees were strengthened by metadata. The #364 adjacent
exclusive temporary + rename path, last signal recheck, released temporary
ownership, byte/ZIP/image limits and documented race/Windows ACL limits remain.
No hard-link requirement or new parallel publication primitive was introduced.

## Verification commands

Before integrating the later main, the initial area selection finished with
1,834 passed, 14 failed and 65 skipped in 180 files. All 14 failures were in
unchanged `scoped-auth.test.ts`, `http-token-store.test.ts` and
`mcp-http-deferred.test.ts`. Running those same three files in a detached,
unmodified checkout of the exact `0cdfefb8f` base, with the same dependencies,
produced 37 passed, the same 14 failed and one skipped. All failed full test
names and their initial error lines matched; the three test files and relevant
auth/token/MCP production modules were byte-identical. These are recorded
Windows baseline failures, not fixed, excluded or rebaselined by this port.

The final pre-integration protocol selection passed all 41 tests in its five
files, including all three real writers, same-chat FIFO scopes, multiple roles,
launch, secret masking, event-stream isolation and late results. Lint, import,
test-type and docs checks passed, with 665 existing type debts and no new error.
The quarantine check reported zero active entries. The final integrated head
was then tested independently of that initial run: **1,935 passed, the same
14 failed and 65 skipped in 187 files** on `e3067a951`. This includes all 41
Office protocol controls, #375's real HTTP seams and tagged/loop tests, #374's
guest/address tests, and 47 functional W10.2 comparisons. The 65 skips consist
of its 63 dedicated-CI cost cases and one existing Windows token-store and
rewind-IO case each. All failed names/initial errors match the exact base.
Four static gates and quarantine check pass on that integrated code; the final
declaration-placement/receipt delta receives its own checks as stated in the PR.

The PR records counts, exact head, Windows classifications and any failures;
this receipt does not turn a skipped or failing broad suite into a green one.

```sh
npm run lint
npm run imports:check
npm run typecheck:tests
npm run docs:check
npx vitest run src/http src/tools/os/office src/tools/os/pptx src/tools/os/ooxml src/tools/read-scope/office-image-taint.test.ts src/tools/read-scope/read-scope-approval.test.ts src/tools/tool-output-secrets.test.ts src/tools/tool-contract-conformance.test.ts src/agent/batch-executor.test.ts src/agent/dispatch src/agent/step-executor.test.ts src/agent/step/step-main-parity.test.ts src/agent/agent-loop-breaker-summary.test.ts src/agent/step/tagged-tool-call-admission.test.ts src/agent/step/tagged-tool-call-reply.test.ts src/tools/os/web/web-guest-browser.test.ts src/tools/os/web/web-fetch-ssrf-guard-embedded.test.ts src/runtime/turn-controller.test.ts src/runtime/composition/runtime-turn-service.test.ts src/llm/grammar/text-contract.test.ts src/prompt/pptx-catalog-stability.test.ts scripts/run-windows-core-tests.test.ts --maxWorkers=1
```

The W10.2 cost cases run in their dedicated CI job with the unchanged 1.20×
ceiling; the command above runs its ordinary functional comparisons. No cost
skip is reported as a passing measurement and no quarantine/timeout is changed.
