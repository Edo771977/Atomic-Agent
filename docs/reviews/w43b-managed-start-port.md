# W4.3b: managed CLI start port clearance

Status: current
Owner: docs/reviews/

Base: main `7e5f3d256d4ac61b5eaeddc0c9e163b1e7283e58`. Upstream #1954 source chain: `a08bb8a03bebe0ffc2f0852425403016c9122dbf` then `575d5f3af19e1e93c2d4af2b05ac7547fd6a9aba`, each imported with `git cherry-pick -x`. Merge source `9e163aeae6afd2c271d1ad412ff8c7ad57a3cddf` is not cherry-picked.

## Behavior and fork adaptations

The CLI recovers a managed chat/embedding port, adopting a matching healthy server or stopping an eligible managed holder. It never relocates or persists another port. A foreign or unknown holder keeps its port. A recorded live daemon retains the existing start refusal. Embedding modules owned by Core keep their separate port policy.

Both upstream imports preserve registered OS identity, canonical images, Linux boot/start ticks, owned-child authority and all #337 timeout/caller ceilings. Anonymous health/catalog probes carry no key. Core adoption additionally verifies its actual listener and current registered OS start under the engine operation lock; it writes the mirror under that lock and rechecks records after asynchronous probes. A pending/unloaded record cannot be revived. Core stop retains its existing lock and authenticated control path, without nested acquisition.

The desktop receives the same ready-line shape on adoption as on launch. One-start context size, growing context, minimum context or suspended prompt cache disables adoption conservatively because those launch settings cannot be established from the existing listener. Cancellation is checked before clearance and again before record writes, direct signals, Core unload or ready output. A matching catalog with a failing health check cannot yield an adopted healthy server.

## Test-first evidence

- Before the first import: `models-start-port-clearance.test.ts` and `port-reclaim.test.ts`: **3 failed, 23 passed**. Missing CLI clearance/adoption and moving a foreign holder reproduced against base. Fork test commit `a3a19d912`; first adapted import `57857233a`.
- Before the second import: CLI clearance **2 failed, 4 passed**, for ready-line format and `--ctx-size`. Test commit `2b835a7a9`; second import `a60cbb45c`.
- Before the Core adaptation: **3 failed, 32 passed**, for changed listener (chat and embedding) and unverifiable start. Existing Core adapter fixture now supplies its actual matching holder.
- Independent Codex review identified cancellation, incompatible growth/cache overrides and health cases. The implementing agent reproduced five failures for cancellation/overrides, plus a matching-catalog/unhealthy server failure and cancellation during Core validation. The reviewer independently reran the green tests. No Claude was used.
- `port-reclaim-core-ownership.test.ts` uses a real operation lock and injected inert process evidence: validation/adoption under lock, unload while waiting, listener replacement after identity probe. Both new test files and the existing reclaim suite are whole-file Windows critical checks.

## Integration and verification

The #351 runtime boundary executes before config/handler dispatch in `src/cli/index.ts`; this slice adds no entry point, nested CLI spawn or bypass. Independent Codex review found no functional startup overlap requiring its merge first. Documentation and Windows classifications remain additive to its work.

Final check results and reviewed/CI SHAs are recorded in the PR and issue #233. No model downloads, paid inference, real user state or release publication are used for verification.
