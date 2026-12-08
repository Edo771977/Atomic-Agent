# LSP lifecycle prerequisites

Status: current
Owner: src/tools/os/fs/lsp/

The inert [process lifecycle](lsp-process-lifecycle.ts) is the first #1905 slice. No runtime consumer, tool registration, document request or new prompt bytes are added. Existing after-edit diagnostics keep their current client and are not routed through this factory yet.

Every new lifecycle launch checks B1 before and after a fresh explicit binary decision, including level 5. Absolute binary/root paths and argv are snapshotted before awaiting consent; changed native canonical paths or observed metadata refuse. This is a path-based launch with a metadata recheck, not descriptor-based exec or protection against arbitrary same-account replacement at the final OS spawn boundary. The owner preview is masked and bounded without silently cutting launch arguments.

Environment credentials, native-loader variables and Node/Python/Ruby/Perl/shell startup hooks are removed. A marked attested runner starts only after mandatory closed-network confinement, even with global sandbox off. Linux uses the existing Bubblewrap private-network/PID and seccomp wrapper; missing or failed confinement never falls back. Windows has no backend, and macOS Seatbelt retains host loopback, so both refuse this factory until their closed-network evidence exists. No network opt-in is exposed.

Cancellation before/during consent starts nothing. A live handle stops the existing command process group, closes all pipes and removes signal/process listeners; child failure and exit also clean up. Pipes and child handles are unreferenced while idle. The same group helper is shared with command jobs. Native runner containment remains the underlying OS boundary.

Tests use an explicit OS/wrapper/spawn fixture for the Linux admission path and no real server. They do not certify new native Linux/macOS confinement. Existing native sandbox/runner suites and future host integration are separate evidence. URI/read scope/input protection, diagnostics framing, pool/idle ownership and tool registration remain later #1905 slices.

Checks: lifecycle and existing LSP tests; command job kill tests; prompt; Windows manifest; lint, imports, test types and docs.
