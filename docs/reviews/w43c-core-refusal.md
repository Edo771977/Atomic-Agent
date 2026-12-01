# W4.3c: Core authentication diagnostics and verified sends

Status: current
Owner: docs/reviews/

Prepared on W4.3b `a414c5c09`, PR #360; published separately only after that predecessor merges. Upstream #1973 source chain: `653152be67ad7a875a07fa53faea46b6085b75f4` → `f52c5a542ae2f90b01542b4f5cb6ad4fe73e4e3b`. Both use `git cherry-pick -x`; merge `3d1ec180934de554faafd9225da3e4382ad8ef0c` is not imported.

## Imported behavior and evidence

- Before S1: **4 failed / 61 passed**, on existing own-engine/client/recovery suites. `core_session` was absent from diagnostics and a Core refusal became LocalPortTakenError. Test commit `097281fe8`; S1 → `8abb9d72f`. First adapted import: 71 tests passed.
- Before S2: **4 failed / 20 passed**, for dead/missing PID and awaiting-exit records. Test commit `6e417b6a2`; S2 → `e34dd5ab4`.
- Transient existing records are reread at most three times, 50 ms apart. Missing files are not waited for. Pending records keep the fork's existing exclusion.

## Fork security adaptations

`core_session` is diagnostic only. It never authorizes a key from an unreadable file or a live PID alone. Every physical managed HTTP send passes an asynchronous listener/OS-start gate, including 5xx retries, key replays, stream open and all four probe endpoints. Verification captures the URL already chosen by the caller, requires a registered matching start or actual owned child, checks own data directory and rechecks records/listener after awaits. Unknown evidence withholds the bearer. External mode keeps its operator key.

The credential gate requires an unambiguous port owner instead of choosing the first IPv4/IPv6 PID. Windows netstat, Unix lsof and Linux ss evidence reject multiple known owners; a Linux ss listener whose PID is unreadable remains unknown. Ordinary stop/reclaim discovery retains its existing default behavior. OS start/image judgment and all #337 deadlines are unchanged.

Core key refresh proves the listener before asking status. Status retains its own lock. A separate short locked phase then rereads the persisted record, compares the returned session, rechecks OS/listener and returns only the persisted key. There is no nested acquisition, no key from a skipped status write and no refresh toward a foreign listener. Both chat and embedding roles are covered.

The gate has a total 3 s ceiling; a caller probe/request AbortSignal can end it earlier and no fetch starts after abort. Incomplete registered identity without an owned handle remains conservative, including absent/blocked PowerShell. A withheld credential gets a fixed authentication diagnosis, rather than a false claim that it was sent and refused. The existing closed 401 type/body filtering remains; raw HTTP text, causes and echoed keys do not become diagnostic content. Turn ceilings 90/270 s, runTurn locking, stable prompt bytes and dispatch protection are untouched.

## Regression proof and checks

The final security and port-owner tests were copied to a clean checkout of pure import `e34dd5ab4`: **17 failed / 20 passed**. They cover unary/streamed unreadable records, ownership changes before refresh/replay/retry, different/unknown/pending identity, both refresh roles, real lock ordering, probe timeout and ambiguous IPv4/IPv6 ownership. Positive loopback alias and external-mode cases pass on both revisions. A further two assertions reproduced the false withheld-key diagnostic before its correction.

Protocol-only Core fixtures explicitly mock OS authorization because their fake session PID is the test process. Separate seam tests use the real gate with injected OS evidence and real operation locks. New test files and affected port-owner/recovery suites are whole-file Windows critical checks. No quarantine/debt allowance, model download, paid inference, user-state operation or Claude is used.

Final gate results, independent Codex review and candidate CI/merge SHAs are reported in the PR and issue #233. The active documentation changes only this slice's triage rows and fork-difference entry.
