# W41.1: Docker self-host

Status: current
Owner: scripts/

Candidate awaiting independent Codex review; not merged or counted as completed coverage of #233. Base: `fb3763f975f64e03520bc95d6c158fd6621875ff`. No equivalent trailer, template or competing self-host PR was found before reservation. CLI/bootstrap and #351's contract remain unchanged.

## Source chain and adaptations

The merge `d3aaebe03c1d7ed668ea1454bab17906b038e5a2` has merge base `6d1f14fcd4ae08e592a71fe52f0146c5aa7bab64`; its complete source branch is:

| Source S | Fork commit | Scope |
| --- | --- | --- |
| de83437eff77b0cabd0752d3d048a66588869338 | 5e1c51ee761a2ec208e036d14ad379fd560e7c71 | Six original files: Dockerfile, compose, dockerignore, README, guide and template test. |
| daf2a96c77d5882c2bb9a029afe13a4383b39413 | 9cd9eb766d80f977528a3c3438a2f1143419cf75 | Runtime ripgrep package and test. |

Both were imported individually with `git cherry-pick -x`, retaining original noreply authors and a noreply committer. Later fork adaptations replace compose owner env/dotenv input with the existing protected file-key helper and unchanged CLI --api-key-file path. The image-only shim validates before key preparation and execs the CLI arguments unchanged. Defined tool-child markers are refused before preparation. No new owner route or consent mechanism is introduced.

The base index digest was verified with `docker buildx imagetools inspect node:25.7.0-bookworm-slim` and pulled by digest: `sha256:e07427bc8f075386eafa62c1ddab758815f1fd11dd8eaacb61919e8b09ab00b3`. Local verification targets Linux/amd64. Node 25.7.0 and bundled npm 11.10.1 were read from that actual base. npm 12.2.2 reports that Node 25.7 is outside its supported engines, so the final image uses bundled npm with all dependency lifecycle scripts disabled, plus explicit TypeScript/starter-skill build and a separate production-dependency install. A successful install/tsc is not evidence that native bindings work; the Docker smoke creates and rereads an actual SQLite chat.

Runtime apt packages come from signed Debian/debian-security snapshot `20261130T000000Z`; historical Valid-Until is disabled for that archive, while signature checks remain. No independent byte-for-byte two-build comparison is claimed. On this host TLS inspection required its already trusted public AVG root as an optional BuildKit secret during npm install. The CA is outside the build context, is not copied into runtime and TLS verification remains enabled.

## Test-first evidence

- Before first S, the original template suite fails collection with missing Dockerfile.
- Before second S, its ripgrep test fails while the five original tests pass.
- Before fork adaptation, all six new fork contract tests fail against the upstream template (env owner input, missing shim, model-probing health, unpinned toolchain, permissive context and unsafe deployment guidance); six upstream tests pass.
- A further policy test fails before replacing unsupported npm 12/Node 25 use with bundled npm and disabled lifecycle scripts.

## Runtime gate and limits

The dedicated `scripts/self-host-smoke.mjs` and self-host workflow build the real image and use only uniquely named/labeled ephemeral resources. Cleanup verifies the exact name/prefix and ownership label for every container/volume; fixture directory cleanup verifies containment and its unique suffix. No global prune or personal resource is used. Network-disabled runtime plus the existing tripwire check outbound attempts; a separate offline bridge case checks only host-loopback publication. No provider/model is needed.

The gate checks filtered context with inert secret/state sentinels, actual non-root UID, git/rg, key mode/owner/single-link, public health, protected-route authentication, SQLite/work/key retention across restart, SIGTERM exit, real orphan reaping, marker/unknown-option refusal and absence of owner bytes in logs/metadata. Build-only CA absence is checked in runtime.

Docker daemon control and same-user authority are not solved by this template; #235/#266 remain deferred. Browser/model/GPU/channel operation and other image architectures are outside this smoke. The self-host image does not mount Docker socket, host home or host PID namespace. Final commands/results are recorded after the actual gate below.

## Observed verification

The actual Linux/amd64 image built successfully and all **11 real Docker checks passed**, including a real SQLite insert/reopen and four named-token roles/revocation. Runtime Node is v25.7.0, UID 1000. Image id: `sha256:2a6b7b375084397219cc794f42601768142f38252b944cb584382f74749e9e8e`. The gate inspected 3217 actual exported context files with inert excluded sentinels. All seven gate containers and both named volumes were ownership-checked and removed. The test shortens only the Docker healthcheck interval/start period to obtain its real healthy status promptly. The separate resolved-Compose inspection confirms host_ip 127.0.0.1, named data/work volumes and no credential environment input.

`npm ci`, lint, imports:check, typecheck:tests, script TypeScript checks and docs:check passed. The two new template/fork suites plus the Windows manifest test have **17 passed**. The wider Windows seam run has **149 passed, 5 failed, 5 skipped** across 11 files. Both unchanged failing files were rerun in a separate baseline worktree at the exact base commit with the same dependencies: **49 passed, the identical 5 failed**. These failures concern Windows token-registry writes; they are not reported as passing or fixed. No production src file changed. Real Linux token creation, role checks and revocation pass in the container.

[Exact source mapping, commands, package versions, checks and baseline failure names](w411-verification.json). The full configured suite, other architectures, external models/browsers/GPU/channels and a byte-for-byte reproducibility comparison were not run. The dedicated workflow is configured for independent CI confirmation after publication, not claimed already successful.
