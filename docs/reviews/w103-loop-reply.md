# W10.3: bounded loop summary and unparsed tagged calls

Status: current
Owner: src/agent/, src/llm/, src/http/

## Source and prerequisite

This port follows W10.2b [#365](https://github.com/Edo771977/Atomic-Agent/pull/365), merged as `d95703c62b59767e2d1810ac84cb6a5a7fdadf0d`. The dedicated branch incorporates that main before the source commits. Issue [#233](https://github.com/Edo771977/Atomic-Agent/issues/233) owns the sequence; #1981/W10.3a follows the merge of this series.

| Upstream | Source commits, in order | Fork commits with `-x` |
| --- | --- | --- |
| #1862, M `5a7d5c2d448987e5ec7f768b863c9e292528b174` | `26c82e3cea3c36b047857ffe83462ed390713c13`, `0774f161451d0c71029228932cce65009f0581f6` | `f8dafa2dbe116c73aa4ebbfce365a78a2c555181`, `aec9f00f55ef4661ac6fe00809ba98ed4efb0a89` |
| #1879, M `f2d5bfd3bdbc28be5114bab4476fbbcaa630738f` | `e39762fcaccbd5bbca8dafd056e0abcd6ef7ebdf` | `58caedf71f4d66c4e09027259b5a284d4ff377a3` |

The first-parent ranges `M^1..M^2` contain exactly these two plus one source commits. Upstream authors and fork committers use noreply addresses. Existing reservations and open PRs were checked before the port; the preparation branch and its inert regression fixtures were preserved.

## Fork adaptations

The breaker can request one terminal-only summary while the existing step, time and spend limits permit it. The catalog stays in the stable prefix. The new `loopSummary` context flag disables parse repair, cut-answer continuation and both automatic and overflow compaction for that summary. It does not authorize the Fusion report allowance. Ordinary `finalReport` handling remains the fork's existing behavior; a cap that refuses the breaker summary closes through its budget outcome. Recovery retains cancellation, policy errors and real ceiling metadata.

A summary text call needs W10.2's complete-value evidence on every transport. Prose containing a quoted call cannot invoke it. Actual native calls retain the native adapter. This reuses the bounded format proof without expanding main's general JSON recognizer.

For tagged output, the step records whether the native adapter actually accepted the completion before foreign-shape text salvage. Metadata presence alone is insufficient: malformed native metadata must not bless a call extracted from prose. Unparsed tagged text never dispatches its recovered work calls; the step retains an error receipt and next-step notice. Independently accepted native calls run once with their own results, so the notice does not claim that they did nothing. Matching closed fences quote tagged examples; unfinished or mismatched fences do not prove a quote. Tagged admission reads raw content with explicitly closed reasoning removed, before Qwen can peel out a JSON suffix and discard its markup. Visible tagged quotations become reply data before the compatibility parser can salvage their inner JSON. A quotation confined to open reasoning is held rather than displayed, while a complete final call after that scratch-space quotation retains W10.2 behavior. The line scan and its visible/raw evidence are cached per completion within the step; no registry recognizer is added. Native reasoning-only salvage receives the same tagged admission when content and the native payload are both empty. Separate reasoning attached to a normal visible answer or a genuine native call remains scratch space and does not gate that answer/call. Untagged reasoning-only JSON retains main behavior, including the existing grammarSkipped repair rule.

`loop_stopped` uses the existing HTTP stream hook, session ownership and `serveWithheld` wrapper. It is extensions-only, breaker-only and absent after the writer closes. Its payload contains only object/session/step/tool and optional detector, without arbitrary event fields or arguments. No broadcaster or new authorization path is introduced.

## Test-first evidence

All execution fixtures register inert tools and spy on dispatch. Providers are fixed completions; no paid inference, real shell command or external web request is used. HTTP ingress tests use ephemeral loopback servers.

- Updated main before any port: 28 failures, 6 passes across 34 cases, including summary, tagged execution, SSE mapping and HTTP ingress.
- Source #1862 alone: 7 failures, 8 passes in summary coverage. These expose extra requests, quoted `finish`, cancellation and ceiling metadata; the fork guard makes them pass.
- Source #1879 alone: 9 failures, 28 passes in tagged coverage, exposing text dispatch, fence boundaries and the mixed-native notice.
- Malformed native metadata as false proof: two focused failures before provenance recording, then both pass.
- Standalone parser compatibility is retained: all 39 existing parsing/repair/mechanical-repair tests remain unchanged and pass after 24 failures exposed the new metadata methods being required outside executeStep. The hostile ATO-1675 fixture is unchanged.
- A summary request timing out now retains time_ceiling and stepCount 13; its timer regression failed before the fix. Existing deadline/cancel/cost coverage and the expanded summary suite pass 34 tests.
- Tagged reasoning-only salvage failed 8 cases with 5 controls passing before the fix. The 13 focused checks now pass, preserving normal visible answers, actual native calls and bare reasoning JSON. The combined final targeted suite passes 279 cases; 63 dedicated cost cases are skipped locally.
- Independent review of the initial port found two P1s: Qwen could peel tags away before admission, and the compatibility parser could execute valid JSON inside a closed XML quotation. Raw-Qwen regression coverage failed 8 cases with 4 controls passing before the first fix. Closed-quotation coverage failed 20 cases with 4 final-array controls passing before the second fix. After both fixes, 226 focused tests pass, including the 47 functional W10.2 comparisons; the 63 cost comparisons remain in the dedicated mandatory CI gate. HTTP ingress, SSE mapping, egress and turn-controller coverage pass 21 tests.

The PR records the independent review, final checks and real CI results on its exact published head. No quarantine, diagnostic-debt allowance or cost threshold is loosened. Protected tools, policy, approvals, memory consolidation and analytics suppression are outside this port.
