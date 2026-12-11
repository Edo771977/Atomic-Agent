# Browser connection observations — night 16

Status: current
Owner: docs/reviews/

Actual measurements: 11 December 2026, Europe/Rome. Base main b0e84115a4.
This is instrumentation and evidence only. No production change, counterfactual
flag experiment or operational bypass reproduction is included.

## Executed experiment

`npx vitest run src/tools/browser/browser-network-observation.test.ts`, twenty
repetitions per platform. Fresh owned Chromium uses buildChromeLaunchArgs and
spawnChrome with only temporary NetLog added. All fixture origins are permitted;
the real request guard is active for an unrelated reserved invalid host. Local
HTTP servers count sockets, incoming bytes and requests independently of CDP.
The iframe's readable content is the positive browser reachability control.

| Mode, twenty repetitions | Windows TCP / HTTP / bytes | Linux TCP / HTTP / bytes | Cache downloads |
|---|---:|---:|---:|
| Ordinary page, no peer reference | 0 / 0 / 0 | 0 / 0 / 0 | 20 per platform |
| Permitted iframe | 23 / 80 / 60480 | 40 / 80 / 55600 | 20 per platform |
| Permitted explicit rel=preconnect | 22 / 0 / 0 | 20 / 0 / 0 | 20 per platform |

Each repetition navigates four times and downloads its cacheable script once.
Native versions: Windows 158.0.8127.108; Linux 156.0.8078.129 in the local container.
Median warm page-navigation time: Windows 57.40 ms plain, 83.13 iframe, 55.98
preconnect; Linux 64.84 / 109.75 / 64.49 ms. Cold launch is separate in the
[JSON evidence](upstream-import-2026-12-11-night16-browser-observation.json).
Before/after a fix is **not executed**, because no fix was justified or made.
The zero counts apply only to the local plain-mode spy, with the iframe control;
they do not describe all browser background networking.

## Hypotheses, evidence and limits

| Hypothesis | Experiment / inspected evidence | Outcome and limit |
|---|---|---|
| Browser speculation before an HTTP decision | Inherited Windows/Linux 40 TCP/40 cases, 0 HTTP/bytes; inspected launch builder; new permitted pages with NetLog | Compatible, not attributed. The launch builder disables background networking, Translate and MediaRouter; these are not a proven blanket preconnect control. Whole-NetLog preconnect jobs also occur in plain mode and include background activity. Source dependencies need a destination-specific causal chain before changing flags. |
| Page-authored rel=preconnect / Link hints | Inspected inherited `keeps an allowed parent readable after refusing a child frame`: disposable page has no authored preconnect hint. New permitted explicit-hint mode independently measures its signature | Authored hints are absent in the inherited fixture. Explicit permitted hints do produce TCP-only traffic, but matching signatures do not establish the old cause. No blocked hint reproduction is added. |
| Target attachment timing | New launch, CDP-ready, target-created, navigation and spy-connection timestamps; inherited target activation/recursive paused attachment tests inspected | Instrumented, not excluded. CDP target metadata and NetLog have different clocks; no interception delay is injected, and no blocked destination is reproduced. An allowed iframe's successful HTTP cannot determine when a blocked iframe's speculative socket began. |

Historical Chromium source documents a disable-preconnect switch, but old source
is not proof that the current installed binaries honor it or that it controls all
three paths. No switch is added based on that assumption. Current Chromium
[loading predictor contract](https://chromium.googlesource.com/chromium/src.git/+/main/chrome/browser/predictors/loading_predictor.h)
and the [HTML preconnect reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/preconnect)
provide context; native observations above determine what is claimed here.

## Validation and remaining work

Executed: 60/0/0 Windows and 60/0/0 Linux. These tests are browser/server/process
measurements, not mocks. No new test is skipped, disabled or quarantined. No RED
production defect is claimed: this PR adds observation tests without changing the
behavior under investigation. Native cases run twenty times. Early Linux snapshot
omitted the untracked new file: no tests found, corrected snapshot then 60/0/0;
that environmental attempt is not called a product regression.

Still **not executed** here: blocked iframe/OOPIF/preconnect before/after a fix,
worker WebSocket filtering, destination-specific socket PID attribution, and
native macOS. Historical blocked counts are explicitly inherited. Before a future
fix, correlate the destination's NetLog source-dependency chain to actual guard
activation without publishing a bypass demonstration, then perform the full native
positive/zero-TCP/cache/timing matrix. Personal Chrome and external CDP must retain
the documented limit; do not modify their profiles or process flags.
