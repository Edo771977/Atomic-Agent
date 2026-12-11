import { lspNodeInvocation, collectLspRuntimeReadPaths, lspReadPolicy, lspChildEnv } from "./lsp-read-isolation.js";
/** Inert lifecycle for the future #1905 LSP client; no document or tool surface. */
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { platform } from "node:os";
import { isAbsolute } from "node:path";
import type { ApprovalGate } from "../../../../approval/approval-gate.js";
import { requireApproval } from "../../../../approval/dangerous-tool.js";
import { activePolicy } from "../../../../policy/policy-active.js";
import { createPolicyEvaluation } from "../../../../policy/policy-enforce.js";
import { markAgentToolChild } from "../../../../sandbox/command-env.js";
import { signalCommandProcessGroup } from "../../../../sandbox/command-job.js";
import { buildOsSandboxPolicy, wrapWithOsSandbox } from "../../../../sandbox/os-sandbox.js";
import { spawnAttestedCommand } from "../../../../sandbox/spawn-attested-command.js";
import { knownSecretsFromEnv, maskSecrets } from "../../../../error-reporting/secret-detector.js";

export interface IsolatedLspStart {
  readonly serverId?: "typescript" | "pyright";
  readonly binary: string;
  readonly args: readonly string[];
  readonly rootDir: string;
  readonly sessionId: string;
  readonly approvals: ApprovalGate;
  readonly signal: AbortSignal;
  /** Live host scope/inventory admission, repeated after consent before spawn. */
  readonly recheck?: () => void;
}
export interface IsolatedLspProcess {
  readonly child: ChildProcessWithoutNullStreams;
  /** Idempotent group cancellation, pipe closure and listener removal. */
  stop(): void;
}
function identity(path: string): string {
  const stat = statSync(path);
  return JSON.stringify([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs, stat.mode]);
}
function checkSignal(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("LSP startup cancelled.");
}

/** Host-only entry: every launch requires a fresh decision; no trust cache or network opt-in. */
export async function startIsolatedLspProcess(options: IsolatedLspStart): Promise<IsolatedLspProcess> {
  checkSignal(options.signal);
  if (!isAbsolute(options.binary) || !isAbsolute(options.rootDir) || options.args.length > 128 ||
      options.args.some(arg => typeof arg !== "string" || arg.includes("\0"))) throw new Error("Invalid LSP launch.");
  const namedBinary = options.binary, namedRoot = options.rootDir;
  const binary = realpathSync.native(namedBinary), root = realpathSync.native(namedRoot);
  if (!statSync(binary).isFile() || !statSync(root).isDirectory()) throw new Error("Invalid LSP launch paths.");
  const args = [...options.args], binaryId = identity(binary), rootId = identity(root);
  const policyCheck = () => {
    const refusal = createPolicyEvaluation(activePolicy(), root).refusal("os.shell.run", { cmd: binary, args });
    if (refusal !== null) throw new Error(refusal);
  };
  policyCheck();
  // Seatbelt retains host loopback; Windows has no filesystem/network backend.
  // Neither can attest this lifecycle's closed-network contract yet.
  if (platform() !== "linux") throw new Error("Closed-network LSP confinement is unavailable on this platform.");
  const strict = options.serverId !== "pyright";
  const invocation = lspNodeInvocation(namedBinary, args, root, options.serverId);
  const runtimeBinary = invocation.command === realpathSync.native(process.execPath) ? invocation.args[0] ?? binary : binary;
  const runtimePaths = strict ? collectLspRuntimeReadPaths(runtimeBinary, root) : [binary, process.execPath];
  const runtimeIdentity = runtimePaths.map(path => [path, identity(path)] as const);
  const policy = strict ? lspReadPolicy(namedRoot, runtimePaths) : buildOsSandboxPolicy({ workspaceRoots: [root], network: false });
  const wrapped = wrapWithOsSandbox(invocation.command, invocation.args, policy, { cwd: root });
  if (!wrapped.ok) throw new Error(wrapped.reason);
  const preview = maskSecrets(JSON.stringify([invocation.command, ...invocation.args]), knownSecretsFromEnv());
  if (Buffer.byteLength(preview) > 4096) throw new Error("LSP launch preview is too large.");
  await requireApproval({ approvals: options.approvals, approvalRequired: true }, {
    sessionId: options.sessionId, tool: "os.code.lsp.start", category: "trust_config", workdir: root,
    reason: strict ? "Start this LSP binary with a closed network and read-only access to the selected project and resolved runtime files." : "Start this LSP binary with a closed network and the standard OS sandbox read policy; exact TypeScript read isolation does not apply to this server.", preview,
    affectedResources: [...new Set([root, binary, runtimeBinary])], commandArgv: [invocation.command, ...invocation.args],
  }, options.signal, true);
  checkSignal(options.signal);
  policyCheck();
  options.recheck?.();
  if (runtimeIdentity.some(([path, initial]) => identity(path) !== initial)) throw new Error("LSP toolchain changed during approval; retry the explicit launch.");
  if (realpathSync.native(namedBinary) !== binary || realpathSync.native(namedRoot) !== root ||
      identity(binary) !== binaryId || identity(root) !== rootId) throw new Error("LSP launch paths changed during approval.");
  const env = markAgentToolChild(lspChildEnv(root));
  checkSignal(options.signal);
  const child = spawnAttestedCommand(wrapped.command, [...wrapped.args], {
    cwd: root, env, fd3Input: wrapped.fd3Input, killOnOwnerExit: true, detached: true, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
  });
  let stopped = false;
  let startupTimer: NodeJS.Timeout | undefined;
  let rejectStart: ((error: Error) => void) | undefined;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    clearTimeout(startupTimer);
    options.signal.removeEventListener("abort", cancel);
    signalCommandProcessGroup(child, "SIGKILL");
    child.stdin.destroy(); child.stdout.destroy(); child.stderr.destroy();
  };
  const cancel = (): void => { stop(); rejectStart?.(new Error("LSP startup cancelled.")); };
  child.once("exit", (code, signal) => {
    stop();
    rejectStart?.(new Error(`LSP server exited during startup (code ${code ?? "none"}, signal ${signal ?? "none"}).`));
  });
  child.once("error", error => { stop(); rejectStart?.(error); });
  options.signal.addEventListener("abort", cancel, { once: true });
  child.unref();
  for (const stream of [child.stdin, child.stdout, child.stderr]) (stream as { unref?: () => void }).unref?.();
  await new Promise<void>((resolve, reject) => {
    rejectStart = reject;
    child.once("spawn", () => {
      // A spawn event alone also occurs for commands that immediately exit.
      // Observe startup once; protocol readiness belongs to the LSP client.
      startupTimer = setTimeout(() => { rejectStart = undefined; resolve(); }, 100);
    });
    if (options.signal.aborted) cancel();
  });
  return Object.freeze({ child, stop });
}
