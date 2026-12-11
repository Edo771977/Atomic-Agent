# Destination-specific iframe TCP evidence — night 17

Status: current
Owner: docs/reviews/

Executed on 12 December 2026, base main 9fb46d0404. Own inert loopback pages,
fresh agent-owned Chromium profiles and real request guards only. No personal
Chrome/CDP/profile/flag changes, production correction or zero-TCP claim.

## Native measurements

Twenty repetitions of all three cases on each platform; four navigations per case.
Each repetition downloads its cacheable script exactly once. Native suites:
120/0/0 per platform (60 browser cases plus 60 parser fixture cases). Parser tests
are **simulated**; browser/socket/cache observations are **executed**.

| Platform/case | Spy TCP | HTTP | Received bytes | Downloads / navigations | Warm median ms |
|---|---:|---:|---:|---:|---:|
| Windows positive iframe | 27 | 80 | 60480 | 20 / 80 | 84.70 |
| Windows blocked, no hints | 25 | 0 | 0 | 20 / 80 | 87.60 |
| Windows blocked, prediction features off | 23 | 0 | 0 | 20 / 80 | 85.32 |
| Linux positive iframe | 40 | 80 | 55600 | 20 / 80 | 104.01 |
| Linux blocked, no hints | 20 | 0 | 0 | 20 / 80 | 96.86 |
| Linux blocked, prediction features off | 20 | 0 | 0 | 20 / 80 | 96.17 |

Versions: Windows 158.0.8127.108, Linux 156.0.8078.129. These counts describe the
spy, not total browser networking. IPv6 attempts rejected before the IPv4 connection
are distinct NetLog socket sources: source counts are not accepted TCP counts.

## Hypotheses, one variable at a time

1. **Prediction features. Executed.** Add only LoadingPredictorUseLocalPredictions,
   LoadingPredictorUseOptimizationGuide, LoadingPreconnectToRedirectTarget and
   LoadingPredictorPrefetch to the existing single disable-features argument.
   Translate/MediaRouter and all other launch behavior remain unchanged. Current
   [Chromium feature declarations](https://raw.githubusercontent.com/chromium/chromium/main/chrome/browser/predictors/predictors_features.cc)
   identify these as prediction features; recognition by a different binary is
   not assumed. TCP remains on both installed versions. This experiment supplies
   no production fix and does not prove which internal prediction path is involved.
2. **Target attachment timing. Executed.** Timestamp actual page-bind and child
   activate entry/exit in the test only, plus launch, CDP-ready, target-created and
   spy connections. Host spy/activation timestamps share one performance clock;
   NetLog has its own clock and recorded tick offset. An existing parent guard
   precedes the observed TCP; child activation does not identify the socket's
   initiating prediction. Windows records a first child-activation start before
   TCP in all 40 blocked cases; that event is not bound to the exact socket
   initiator. Linux records no child activation in its 40 blocked cases. No
   delays, disabled guards or changed interception are
   injected. Timing alone is not a demonstrated causal edge.
3. **Authored hints. Executed.** The blocked parent contains only ordinary text,
   the local cacheable script and an iframe: no rel/preconnect, Link header or
   speculation rule. TCP persists. This excludes an authored hint in this fixture,
   not every browser prediction source.

## Destination dependencies and the remaining gap

The parser starts only at TCP_CONNECT/ATTEMPT addresses for the exact spy port,
keys sources by type plus ID and follows recorded source_dependency edges. It
does not infer a cause from whole-log preconnect counts. Positive cases resolve
socket → connect job → stream job → URL request. The blocked sources resolve to
their connect job, but **zero complete recorded paths** reach an initiating request
or preconnect controller in all 40 blocked cases per platform.

One retained Windows sample has blocked socket sources 150/151 → connect job 149;
source 150 is the failed IPv6 attempt. Stream job 148 has the same destination and
pool group as 149; preconnect controller 147 names that destination. NetLog does
not emit the connecting dependency edges for those preconnect sources. Their
matching destination/group/time is a candidate relationship, not a proved full
chain. Background Google jobs are unrelated and never substituted for it.

Therefore the original #555 cause remains incompletely attributed. No flag is
promoted to production; no before/after correction or successful zero-TCP gate is
claimed. Before a fix, obtain the missing controller/job link with installed-version
instrumentation, then require 20 Windows and 20 Linux zero-TCP repetitions with
positive control, cache 1/4 and before/after medians.

[Compact measurements and log digests](upstream-import-2026-12-12-night17-browser.json)
preserve every repetition. Reproduce with
`npx vitest run src/tools/browser/browser-network-causality.test.ts scripts/netlog-destination-chain.test.ts`.
`ATOMIC_AGENT_NETLOG_EVIDENCE_DIR` optionally retains full own-browser NetLogs in a
host-selected evidence directory; they are not published as application output.
No existing test is skipped, disabled or quarantined. No failing production change
is claimed on main: this proposal adds diagnostics only. Native macOS is not executed.
