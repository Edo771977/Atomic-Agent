# W40.2c Fusion dependency-chain timing

Status: current
Owner: src/tools/fusion/

W40.2c ports upstream #1637 on fork base 56e906567, after #367 and #414. The report measures work performed by workers dispatched in this call. Reviewer retries retain both attempts, and a proposing parent, child attempts and downstream dependents remain connected. Previously carried results contribute no new work.

| Upstream source | Fork cherry-pick | Purpose |
| --- | --- | --- |
| 6c7a1f1ae380bef5d16016cd45d262d223ea04bd | c2ac4c684050bb91246c2dbf8ae58982b7eef1bf | Path calculation and report |
| a645d82657765883c5fd261327ba6baa7379d4d4 | a4567e98997377a0df54789ad4875bf414982cd8 | Formatting and timing-independent result assertion |

The source tests were staged in ac231711a before the implementation, and failed to collect without the module. Six fork cases failed on the imported implementation for held checks, never-served rows, invalid capacity and excess observed work. Queue time and held checks are deducted from row duration. Scheduler admission occurs outside that timer. The local estimate uses the dispatch window and known admission capacity, with local placement determined by the provider. A mixed replacement with no per-provider breakdown omits the estimate. The estimate describes unused admitted slot time, independent of GPU telemetry, request-wall throughput, billing and forecast.
