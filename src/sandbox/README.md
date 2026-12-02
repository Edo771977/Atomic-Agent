# Command execution

Status: current
Owner: src/sandbox/

Owns command jobs, output caps and process-tree cancellation. Preserve shell interpretation and explicit cancellation; dispatch approval lives in the caller wrapper.

Entry point: [command-runner.ts](command-runner.ts).

Linux runner cleanup also checks [kernel child lists](tool-runner-lifetime.ts) after a negative whole-process snapshot. It compares all runner threads' child lists around live-state reads so a fork/adoption during enumeration cannot authorize early cleanup. Changed or unavailable evidence retains the record and uses the existing cancellable poll; stable exited single-task children permit completion without waiting indefinitely for adopted zombies. Only exact initial compiler-child start identities are excluded. The deterministic [lifetime tests](tool-runner-lifetime.test.ts) and [exit/cleanup callbacks](tool-runner-entry.test.ts) use simulated I/O; the existing native Linux runner test remains the integration gate.

A failed Linux process census during completion checks also retains attestation and retries at the next poll. Cleanup requires a subsequent verifiable negative view; a transient read failure does not replace the command's exit status. macOS retains its existing rejection on a failed process census.

Windows process snapshots query the local Win32_Process provider through System.Management, retain parent PID and DMTF creation identity, and serialize through the shared [CLR JSON setup](tool-windows-json.ts). The reader requires no CIM/Utility cmdlet autoload. The existing 15-second probe bound and refusal on unavailable or empty snapshots remain.

The 64-bit Windows [Job Object ABI](tool-windows-job-api.ts) is defined with Reflection.Emit inside the trusted helper. It uses no external CSharp compiler, DLL cache or shared broker. Pipe, JSON and ACL setup uses direct CLR constructors and the system System.Web.Extensions serializer without Utility cmdlet autoload. Each launch keeps its own job and authenticated payload channel; creation-time assignment, owner ACLs, failure refusal and cleanup remain enforced. The native startup fixture reports cold and contiguous launch phases without exposing command data.

[spawn-attested-command.ts](spawn-attested-command.ts) places marked shell/verification executions under a dedicated [runner](tool-runner.ts) before command code starts. Owner-only records bind the PID, start identity and execution ID; the CLI restores child restrictions even after an environment reset. Linux uses an optional Python subreaper helper, Windows a private Job Object assigned during CreateProcess (Windows 10 / Server 2016+), and macOS ancestry/group evidence. [Protocol, guarantees and limits](../cli/docs/tool-runtime-boundary.md). The runner preserves startup errors, stdin, output capture and cancellation. Its authenticated bootstrap channel keeps argv/environment in memory; no payload file is written. POSIX records remain live while private group/session members remain, and macOS excludes only the exact ps observer PID from liveness. It is separate from the optional filesystem/network sandbox below.

Windows internal executables use [windows-system-executable.ts](windows-system-executable.ts): `taskkill.exe` and the command-interpreter fallback are addressed by absolute host `SystemRoot`/`windir` paths under `System32`, never by a cwd/PATH search. Relative or absent OS roots fall back to the absolute standard Windows location; an unavailable executable keeps the existing error/direct-child fallback. A fully qualified explicit `ComSpec` remains configurable, but command/checker environment overrides cannot choose the OS root used by the fallback.

[command-env.ts](command-env.ts) builds the environment of an agent-run command: the agent's own environment minus secret-looking variables (names with KEY, TOKEN, SECRET, PASSWORD and similar, plus a list of known provider keys), with an explicit passthrough list (ATO-347). Git's `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_i` / `GIT_CONFIG_VALUE_i` set is filtered as a unit: entries carrying a credential (`http.*extraheader`, `credential.*helper`, a URL with a password) are dropped and the rest renumbered, so git never sees a count without its keys. It is a deny filter rather than the MCP allowlist because a shell command needs the user's full toolchain environment. `os.shell.run`, `os.git.*`, hooks and skill scripts call it with the configured passthrough. It is also the default of `runCommand` and `startCommandJob` (ATO-175): a caller that passes no `env` (ripgrep, trash, process list/kill, curl, window scripts, capability probes) gets the filtered environment, never the raw `process.env`. A child that really needs a key gets an `env` built and passed explicitly by its caller: the subscription CLIs (`cli-child-env.ts`) and `gh auth token` do this. Read the root instruction route and the underlying domain instructions before cross-domain changes.

[command-toolchain-env.ts](command-toolchain-env.ts) adds, for `os.shell.run` after its filter, fixed non-interactive switches and the user's toolchain PATH (macOS `/etc/paths`, Homebrew, nvm, pyenv and similar folders that exist; never the login shell, whose rc files the agent can write), appended after the inherited PATH so nothing already found is shadowed (ATO-1252). Subscription CLI runners take only its appended PATH after their separate finite filter, without the non-interactive switches. It reads no variable back from the agent's environment except PATH.

[os-sandbox.ts](os-sandbox.ts) applies the OS sandbox to shell jobs and verification command processes. Set `ATOMIC_AGENT_SANDBOX=workspace` to enable it or `off` to disable it. Linux uses Bubblewrap with a private PID namespace and procfs. macOS uses a parameterized Seatbelt profile and keeps its host loopback available. Windows has no backend. A requested sandbox that fails to start never reruns the command without confinement.

Native Windows Safe Mode refuses commands when requested. The [Windows assessment](../../docs/user/windows-sandbox-assessment.md) records the research results. Run the CLI or TUI inside WSL2 to use the Linux backend.

On x64 and arm64 Linux, Bubblewrap loads a host-generated seccomp filter from a private pipe on file descriptor 3. Offline shell, verification and Git processes cannot create new Unix-domain sockets or datagram socket pairs. Stream and sequenced-packet pairs remain available for private IPC. On other CPU architectures only the existing namespace and filesystem protections apply.

The verify service supervisor receives readiness and HTTP probes through its inherited standard input. It makes each probe inside the isolated network and returns a tagged response on standard output. Service logs travel separately from probe responses. The service inherits no probe input, and the host creates no relay socket in the workspace.

An offline workspace command drops the container, SSH/GPG agent and D-Bus socket variables. On Linux the filesystem masks include the absolute Unix socket selected by `CONTAINER_HOST`. A one-time network approval retains the fork's existing SSH, Docker and session-bus environment restrictions.

The working directory and temporary directories are writable. A command-supplied `cwd` adds no permissions. The state directory and known credential locations are hidden. On Linux, the available mounts also limit ordinary reads. OS permissions and the dispatch read scope still apply. See the user guide for the Linux mount list and coverage of local and directory-service homes. Linux blocks direct IP access to the host and the outside network when isolated. Pathname Unix sockets on Linux and process metadata on macOS have separate security boundaries.

On Linux, Safe Mode starts an asynchronous read of the system trees during runtime startup to warm the kernel filesystem cache. Each launch still scans the current mounts, socket masks and workspace Git metadata. If inventory exhausts its 30-second budget, Safe Mode reports the slow phase and refuses the command. A single blocked filesystem call may run past that deadline.

For activation, one-time network consent and service verification limits, see the [user guide](../../docs/user/os-sandbox.md).

Checks: `npx vitest run src/sandbox` when tests are present; `npm run lint`; `npm run docs:check`.

Stdio MCP servers do not use this wrapper yet. Upstream #1630 remains deferred until the server process has enforced host egress and fork state/trust protections. The macOS Seatbelt backend above remains part of main. [B6b review](../../docs/reviews/b6b-mcp-sandbox.md).
