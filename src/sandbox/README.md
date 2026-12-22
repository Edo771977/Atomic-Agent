# Command execution

Status: current
Owner: src/sandbox/

Owns command jobs, output caps and process-tree cancellation. Preserve shell interpretation and explicit cancellation; dispatch approval lives in the caller wrapper.

Entry point: [command-runner.ts](command-runner.ts).

The inert LSP lifecycle opts its attested Linux runner into a host-owned liveness pipe. [tool-runner-owner.ts](tool-runner-owner.ts) terminates the runner's private process group on EOF or pipe failure, including when its agent owner receives SIGKILL. The pipe is independent of command stdin and seccomp fd 3, never a tool argument or grant. Other command lifetimes retain their existing contract. This opt-in refuses on other platforms; Windows LSP still has no closed-network backend. Native Windows commands retain the existing Job Object boundary below.

Linux runner cleanup also checks [kernel child lists](tool-runner-lifetime.ts) after a negative whole-process snapshot. It compares all runner threads' child lists around live-state reads so a fork/adoption during enumeration cannot authorize early cleanup. Changed or unavailable evidence retains the record and uses the existing cancellable poll; stable exited single-task children permit completion without waiting indefinitely for adopted zombies. Only exact initial compiler-child start identities are excluded. The deterministic [lifetime tests](tool-runner-lifetime.test.ts) and [exit/cleanup callbacks](tool-runner-entry.test.ts) use simulated I/O; the existing native Linux runner test remains the integration gate.

A failed Linux process census during completion checks also retains attestation and retries at the next poll. Cleanup requires a subsequent verifiable negative view; a transient read failure does not replace the command's exit status. macOS retains its existing rejection on a failed process census.

Windows x64 and ARM64 use [one native snapshot](../native/windows-process.ts) for the parent chain and truncate creation FILETIME to DMTF microseconds. An invalid or incomplete census is indeterminate. Without node:ffi, Windows process snapshots query the local Win32_Process provider through System.Management, retain parent PID and DMTF creation identity, and serialize through the shared [CLR JSON setup](tool-windows-json.ts). The reader requires no CIM/Utility cmdlet autoload. The existing 15-second probe bound and refusal on unavailable or empty snapshots remain. Runner ancestry ends at the Windows Idle row (PID 0, parent 0), or where the parent creation identity is newer than its child: Windows retains ParentProcessId after parent exit, so a reused PID is not an ancestor. Every authenticated live runner still requires its independent Job membership check; unknown identities and genuine cycles remain indeterminate. Directory, record and live Job checks still apply.

The 64-bit Windows [Job Object ABI](tool-windows-job-api.ts) is defined with Reflection.Emit inside the trusted helper. It uses no external CSharp compiler, DLL cache or shared broker. Pipe, JSON and ACL setup uses direct CLR constructors and the system System.Web.Extensions serializer without Utility cmdlet autoload. Each launch keeps its own job and authenticated payload channel; creation-time assignment, owner ACLs, failure refusal and cleanup remain enforced. The native startup fixture reports cold and contiguous launch phases without exposing command data.

[spawn-attested-command.ts](spawn-attested-command.ts) places marked shell/verification executions under a dedicated [runner](tool-runner.ts) before command code starts. Owner-only records bind the PID, start identity and execution ID; the CLI restores child restrictions even after an environment reset. Linux uses an optional Python subreaper helper, Windows a private Job Object assigned during CreateProcess (Windows 10 / Server 2016+), and macOS ancestry/group evidence. [Protocol, guarantees and limits](../cli/docs/tool-runtime-boundary.md). The runner preserves startup errors, stdin, output capture and cancellation. Its authenticated bootstrap channel keeps argv/environment in memory; no payload file is written. POSIX records remain live while private group/session members remain, and macOS excludes only the exact ps observer PID from liveness. It is separate from the optional filesystem/network sandbox below.

Windows internal executables use [windows-system-executable.ts](windows-system-executable.ts): `taskkill.exe` and the command-interpreter fallback are addressed by absolute host `SystemRoot`/`windir` paths under `System32`, never by a cwd/PATH search. Relative or absent OS roots fall back to the absolute standard Windows location; an unavailable executable keeps the existing error/direct-child fallback. A fully qualified explicit `ComSpec` remains configurable, but command/checker environment overrides cannot choose the OS root used by the fallback.

[command-env.ts](command-env.ts) builds the environment of an agent-run command: the agent's own environment minus secret-looking variables (names with KEY, TOKEN, SECRET, PASSWORD and similar, plus a list of known provider keys), with an explicit passthrough list (ATO-347). Git's `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_i` / `GIT_CONFIG_VALUE_i` set is filtered as a unit: entries carrying a credential (`http.*extraheader`, `credential.*helper`, a URL with a password) are dropped and the rest renumbered, so git never sees a count without its keys. It is a deny filter rather than the MCP allowlist because a shell command needs the user's full toolchain environment. `os.shell.run`, `os.git.*`, hooks and skill scripts call it with the configured passthrough. It is also the default of `runCommand` and `startCommandJob` (ATO-175): a caller that passes no `env` (ripgrep, trash, process list/kill, curl, window scripts, capability probes) gets the filtered environment, never the raw `process.env`. A child that really needs a key gets an `env` built and passed explicitly by its caller: the subscription CLIs (`cli-child-env.ts`) and `gh auth token` do this. Read the root instruction route and the underlying domain instructions before cross-domain changes.

[command-toolchain-env.ts](command-toolchain-env.ts) adds, for `os.shell.run` after its filter, fixed non-interactive switches and the user's toolchain PATH (macOS `/etc/paths`, Homebrew, nvm, pyenv and similar folders that exist; never the login shell, whose rc files the agent can write), appended after the inherited PATH so nothing already found is shadowed (ATO-1252). Subscription CLI runners take only its appended PATH after their separate finite filter, without the non-interactive switches. It reads no variable back from the agent's environment except PATH.

[os-sandbox.ts](os-sandbox.ts) applies the OS sandbox to shell jobs and verification command processes. Set `ATOMIC_AGENT_SANDBOX=workspace` to enable it or `off` to disable it. Linux uses Bubblewrap with a private PID namespace and procfs. macOS uses a parameterized Seatbelt profile and keeps its host loopback available. Windows has no backend. A requested sandbox that fails to start never reruns the command without confinement.

Workspace policy construction rejects the host home, its ancestors and every filesystem root before granting any workspace access. Existing paths and missing suffixes resolve through their canonical parents; Windows uses native canonicalization to expand junctions and 8.3 names, with case-insensitive ancestry checks. Choose a normal project subdirectory. This admission check does not enable a Windows sandbox.

Native Windows Safe Mode refuses commands when requested. The [Windows assessment](../../docs/user/windows-sandbox-assessment.md) records the research results. Run the CLI or TUI inside WSL2 to use the Linux backend.

On x64 and arm64 Linux, Bubblewrap loads a host-generated seccomp filter from a private pipe on file descriptor 3. Offline shell, verification and Git processes cannot create new Unix-domain sockets or datagram socket pairs. Stream and sequenced-packet pairs remain available for private IPC. On other CPU architectures only the existing namespace and filesystem protections apply.

The verify service supervisor receives readiness and HTTP probes through its inherited standard input. It makes each probe inside the isolated network and returns a tagged response on standard output. Service logs travel separately from probe responses. The service inherits no probe input, and the host creates no relay socket in the workspace.

An offline workspace command drops the container, SSH/GPG agent and D-Bus socket variables. On Linux the filesystem masks include the absolute Unix socket selected by `CONTAINER_HOST`. A one-time network approval retains the fork's existing SSH, Docker and session-bus environment restrictions.

Sandboxed command environments redirect implicit shared caches to a distinct temporary root for each command. Yarn uses XDG_CACHE_HOME for classic; no YARN_* variable is injected, so Yarn 4 global defaults and Berry project caches keep their own configuration. Project and user .npmrc cache/cache-dir keys suppress the corresponding npm_config_cache/npm_config_cache_dir override; the effective command cwd is used for project discovery. No npm_config_store_dir is injected: pnpm keeps project .npmrc store-dir precedence. Readable explicit GOMODCACHE, CARGO_HOME, GRADLE_USER_HOME and Maven repositories outside the canonical home retain their values, without adding any sandbox mount or writable grant. Maven appends a private repository only for a temporary path without whitespace; otherwise it keeps the default. Shared home caches gain no writable grant. Sandbox-off shell and Git keep their original cache environment and argv. The mapping creates no directory or reusable cache store.

The working directory and temporary directories are writable. A command-supplied `cwd` adds no permissions. The state directory and known credential locations are hidden. On Linux, the available mounts also limit ordinary reads. OS permissions and the dispatch read scope still apply. See the user guide for the Linux mount list and coverage of local and directory-service homes. Linux blocks direct IP access to the host and the outside network when isolated. Pathname Unix sockets on Linux and process metadata on macOS have separate security boundaries.

On Linux, Safe Mode starts an asynchronous read of the system trees during runtime startup to warm the kernel filesystem cache. Each launch still scans the current mounts, socket masks and workspace Git metadata. If inventory exhausts its 30-second budget, Safe Mode reports the slow phase and refuses the command. A single blocked filesystem call may run past that deadline.

For activation, one-time network consent and service verification limits, see the [user guide](../../docs/user/os-sandbox.md).

Shell, verification and sandboxed Git use `prepareOsSandboxEnv` with the effective cwd and the same cache policy. Linux caches live in Bubblewrap's private `/tmp`; destroying the namespace removes them without deleting any similarly named host directory. Seatbelt commands receive a fresh host-created cache lease through the authenticated runner payload, separate from environment variables. After the completion check the runner removes only that lease, comparing the native directory's full-width device/inode identity. Whole-tree completion is fully established only on Linux with its subreaper and kernel child lists. On macOS an orphan that double-forks and calls setsid can escape the ancestry/group census, so this check does not prove that every descendant has stopped using the cache. Directory replacements and links refuse cleanup; explicit project/user caches are never cleanup targets. Cleanup never changes permissions. When recursive removal fails with EACCES or EPERM it retains the lease and returns false; it does not attempt permission repair. Later recovery is separate from this command cleanup. Sandbox-off executions create no lease. Sandboxed buffered and streaming Git, including private object import, use the same attested spawn seam as shell and verification. General runCommand keeps filtered spawning unless its host supplies a private lease or selects sandbox-Git attestation; a child environment marker alone does not select that route, preserving subscription CLI buffered/streaming behavior.

A forced runner kill or unavailable process census cannot prove that descendants stopped using a host cache. Such a lease is retained rather than deleting an unverified directory; startup recovery is described below; no periodic background deletion is added. Native Linux namespace isolation requires the dedicated Bubblewrap job. The lifecycle tests separately cover real descendant completion without requiring namespace privileges. Simulated Darwin selection on Windows/Linux verifies the lease protocol, not the Seatbelt backend.

Native Git/Fusion integration cases each run in a separate Vitest child process,
with independent temporary fixtures and environment stubs. A late finally after
a failed child timeout cannot reset the next case's HOME, XDG_CONFIG_HOME or Git
configuration. Each child case has 45 seconds for cold inventory and attested
launches; the command wrapper has 60 seconds to include setup/teardown, and the
parent case has 75 seconds so command cleanup precedes its own timeout. All four
native cases and their assertions still execute; child name filters select one
case per process, not a quarantine or omission of the other cases.

Checks: `npx vitest run src/sandbox` when tests are present; `npm run lint`; `npm run docs:check`.

Stdio MCP servers do not use this wrapper yet. Upstream #1630 remains deferred until the server process has enforced host egress and fork state/trust protections. The macOS Seatbelt backend above remains part of main. [B6b review](../../docs/reviews/b6b-mcp-sandbox.md).

[Global usage operator context](usage-operator-context.ts) reuses the process table and runner discovery/containment checks above. Admission is bound to the current PID/start identity in a private WeakMap; JSON, object clones, bearer roles and model arguments cannot construct an admitted context. The TUI host captures once and passes only through callbacks; each global open/refresh verifies fresh OS provenance before reading history/config or projecting totals. CLI captures for its invocation and uses the same verification. Unknown/failed probes and registered tool children refuse, including a child with one-shot consent. The compatibility marker can refuse but never authorize. This is the documented OS execution boundary, not proof of a physically present human or protection against arbitrary same-account code outside its guarantees.

Usage requires `findToolRunner({ strictDiscovery: true })` for both admission and subsequent checks. Empty or uncreated discovery directories are verified absence; enumeration failures such as EACCES, EIO and ENOTDIR refuse the global read. Once a record has been enumerated, unavailable stat/open/read/close, unverifiable metadata and unavailable permission/containment attestation are indeterminate even if liveness could not yet be read. An enumerated record reporting ENOENT is not the same proof as an uncreated registry. A fully parsed record with a terminated or reused PID remains stale and is ignored. A live Windows record requires its execution-bound Job identity; negative Job membership is verified absence, while malformed/missing identity refuses. POSIX negative proof needs the documented private group/session and caller snapshot fields. Positive verified containment can still deny usage despite other indeterminate records. Existing runner callers retain their previous behavior when the option is omitted. No model or CLI argument can select this option or a discovery directory for usage.

The #1827 third-slice [mount proofs](sandbox-cache-mount-proof.test.ts) audit the existing cache policy without adding production grants or MCP wiring. Shared home caches are absent from explicit writable roots; Seatbelt keeps deny-write plus parameterized workspace/temp grants. Windows verifies policy path normalization through native junction/8.3 spellings; it does not prove native write isolation. Native Linux/Bubblewrap and macOS/sandbox-exec cases separately attempt an inert cache write while requiring an ordinary project write and private-cache write to succeed. Fixtures are created in beforeAll beneath the OS temporary directory, never in the checkout or personal caches. Linux uses the private /tmp mount for its private cache and requires ATOMIC_AGENT_REQUIRE_BWRAP=1; root additionally requires ATOMIC_AGENT_SANDBOX_ALLOW_ROOT=1. Missing opt-in/host or root consent is a named skip, not a pass; a required backend that fails launch or isolation fails the test. The dedicated sandbox-bubblewrap workflow includes this proof in both user and root modes. The tests do not attest a platform on which they were skipped. Runner/verify private-cache cleanup remains slice 4.


## Retained lease recovery (#1827, depends on #519)

New leases carry owner-only schema-v1 .lease.json metadata bound to their
canonical path, dev/ino, creator PID, UID and creation time. Darwin runtime
startup schedules [the scavenger](sandbox-cache-scavenger.ts) with an unrefed
setImmediate immediately before returning the fully constructed runtime, never
blocking its construction on the process census. It considers only
immediate own-prefix directories under the canonical OS temp root, owned by
the current UID, at least 24 hours old. Old leases without verified metadata,
unknown owners and unsupported process inventories remain on disk. Ownership,
bounded valid metadata, age and creator liveness (process.kill(pid, 0)) are
checked first. Only ESRCH proves the creator absent; EPERM/unknown retains it.
The expensive census runs only when at least one candidate survives these
filters, so a recent, unmarked or live-owner lease never starts it alone.

The host census is conservative: a live creator PID or any process reference
to the lease retains it. Linux checks same-UID environments, argv, cwd and open
descriptor paths, between equal PID/start snapshots. ENOENT/ESRCH entries
that disappear during reads trigger a fresh attempt, with all earlier
references discarded; at most three attempts are made, only for process churn.
Final uncertainty or EACCES on a live same-UID process retains the lease.
The native orphan test scopes real /proc reads to its own process and terminated
creator, separately from the deterministic complete-census churn tests. Darwin checks environment/
argv and lsof paths between equal process snapshots, excluding only each exact
ps observer. Failed, changed, inaccessible, oversized or incomplete evidence
authorizes no removal. It never signals a process. Same-account arbitrary code
can conceal a future path held only in its memory; this is cleanup of the
runtime's leases under its documented process boundary, not OS isolation from
such code. In particular the existing Darwin double-fork/setsid limitation is
not claimed solved by the scavenger.

Before removal the normal lstat/dev/ino/realpath cleanup runs again. No symlink
is followed outside the lease. Permissions are never repaired; EACCES/EPERM
retains the lease, and directory/file/hard-link modes are unchanged. Explicit GOMODCACHE, CARGO_HOME and .npmrc
are neither inventoried as deletion targets nor modified. Recovery is bounded
to 2,000 candidate directories and a bounded host process inventory, with no
periodic timer, broker, new grant or MCP integration.

Native Seatbelt on macOS: **not run** (no macOS host available). Deterministic
Darwin protocol checks do not attest Seatbelt or macOS process completeness.
Linux non-root native orphan recovery is separate evidence. Windows has no
new sandbox or production UID/census backend; its filesystem and alias tests
exercise the required host test seams.

The macOS census uses bounded asynchronous ps/lsof/ps probes in the deferred
setImmediate job. Pending probes yield the event loop; timeouts and uncertainty
retain the lease. Native macOS census and Seatbelt evidence are not run on this host.

Only `readPrivateCacheUsageAsync` is exported. Its synchronous Linux /proc helper
is private; Darwin has no synchronous census API.

Startup cache recovery uses a contained asynchronous sweep; each external process census is limited to 5 seconds and 16 MiB of captured output. A failed, oversized or incomplete census retains the cache rather than authorizing cleanup.
