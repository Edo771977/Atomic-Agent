# W40.2a: integrate window-fit main with R10

Status: current
Owner: docs/reviews/

Author integration evidence for independent A2 review, not approval. Parent: `7fe6b91d94aa1038f5d4bfbe2f0adc7f3c3024df`. One integration of main `c08b595ffb5403d18747e83a41656204e35d5c55` (fork #386). No unmerged #351 source is imported.

## Incoming contracts

| Fork source | Upstream source | Contract retained |
| --- | --- | --- |
| `f4242be047cbab2ffde9b3834247ab9c0b183e89` | `4d34e1e4929208241e0befcf9788cd7f9b30bcf2` | Share a crowded local window between reply reserve and transcript, bounded pinned repack, reject fixed sections that leave no room before a request. |
| `fe1a4d06e8ad4f31709908039a123968d297ea56` | `957c468ed47ba2369348faef257aebaa9dd41920` | Report the actual shared reserve and apply the guard on rebuilt fallback prompts. |
| `d038376cebd8dd12bb70fe1d6f4de9fa76ad50eb` | `4ba9fcd432d7da943a56d6818e78afb5c41eda0c` | Rebuild for a smaller known local link, leaving same/larger windows unchanged. |

## Resolution by hunk

| File/hunk | Resolution |
| --- | --- |
| step-inference, initial prompt | Keep R10 boundary creation and private attachment; retain main's assertPromptFitsWindow immediately after that prompt notification, before subsequent prompt capture/request setup. |
| step-inference, per-link prompt | Attach the same request-local boundary to the rebuilt prompt, then retain main's guard and subsequent context-capacity check in their original order. |
| llm-link-attempt, final helpers | Keep main's complete smallerLocalWindow helper and unchanged prepareParams condition; append the complete original R10 notifyTransportCompleted helper. Successful unary/stream completion still notifies before settlement/history. |

No reserve, fit threshold, provider choice, ownership, privacy or accounting policy is chosen differently. The collector keeps its own clock. Private boundary, collector and public event types are unchanged from R10; no provider timestamp or public field is added. A rejected fit has no successful completion boundary or accounting callback.

## Test-first integration evidence

The four combined tests fail when the two modules keep only R10: missing promptWindow/rebuild/guard behavior. Six selected cases fail when they keep only main: request-wall includes local I/O and the timing hook is absent. The composed resolution passes all ten selected cases. Other modules are the same auto-merged main in both negative controls; these are semantic assertions, not missing imports.

The new real Step + fallback-seam tests cover unary/stream on a smaller fitting window, with 700 ms before the per-attempt rebuild, 2 s transport, 250 ms settlement, 500 ms synchronous history, and 250 ms late observer work. Only the 2 s request is measured (60 tokens/30 tok/s); send, settlement, history and usage callback each occur once. The unfit-window cases refuse before send/accounting and expose no fabricated generation sample. Main's existing same-window and fixed-part guard tests stay intact.

[Exact hunk contents and RED/green names](w402a-main2-window-fit.json). Focused commands and final gate results are provided in the local delivery report on the frozen merge SHA. The functional W10.2 parity selection is run without its existing dedicated cost benchmark matrix; that matrix and the complete Linux/Windows suites remain CI checks. No timeout or exclusion is widened, and no global local suite is claimed.

## Focused results and corpus limit

The 23-file focused run passes 536 tests and fails two existing vision corpus cases, `llama-public` and `llama-shield`. Both differ by 382 prompt bytes from their frozen references (59,683 -> 60,065 and 59,863 -> 60,245). The same two cases and exact received hashes fail with the original c08 versions of **both** conflicting modules restored, all other merged modules/fixtures unchanged. This isolates the conflict resolution; it is not a claim that a separate pure-main checkout passed. No golden expectation was changed. The 47 selected functional parity cases pass; 63 dedicated benchmark cases remain skipped by the existing selection.

Commands (native Windows, one worker; reports are external to the checkout):

```powershell
node node_modules/vitest/vitest.mjs run --maxWorkers=1 <files in ../w402a-main2-test-files.json>
node node_modules/vitest/vitest.mjs run --maxWorkers=1 src/agent/step/step-main-parity.test.ts -t 'sixth review: parity outside the retained guarantees'
```

The 23-file set includes all R10 seams, smaller-window/guard/repack tests and the Windows manifest's seven executable classification tests. The two corpus failures are retained for the main contract owner and independent A2 review; they are not reported as passing.

Static gates: lint, imports, test typecheck and docs all pass. Test typecheck retains 663 explicit debt diagnostics with no new errors (5,788 roots, 135 test TSX); the ledger is inherited from main, not extended. Windows manifest unit tests pass all seven cases. These are local results; remote CI and independent review of the merge head are still required.
