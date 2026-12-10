import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { HOST_REQUEST_TYPES, SIDECAR_EVENT_TYPES, type AgentEvent, type HostRequestType } from "./protocol.js";
import { resolveLimits, SdkError, type SdkLimits } from "./limits.js";

// Mirrors the fork's closed request-error vocabulary, never server text.
export const REQUEST_ERROR_MESSAGES = {
  app_preview_unavailable: "Local app preview unavailable. Enable tools.apps.enabled, memory and read scope, and use Linux with verified Bubblewrap network isolation and installed Chromium. No fallback is permitted.",
  app_content_changed: "Local app changed. Open it again for a new explicit approval.",
  app_preview_declined: "App preview was not opened. A human decision is required; a denial remains in force for this turn.",
  invalid_request: "no active runtime — call start_session first", unknown_method: "Unknown request method.",
  invalid_params: "Invalid request parameters.", session_mismatch: "The requested session is not active.",
  session_busy: "The active session changed. Submit the request again.", handler_failed: "The request failed.",
} as const;
export class AtomicAgentError extends Error {
  readonly code: keyof typeof REQUEST_ERROR_MESSAGES;
  constructor(readonly requestType: HostRequestType, code: unknown) {
    const safe = typeof code === "string" && Object.hasOwn(REQUEST_ERROR_MESSAGES, code)
      ? code as keyof typeof REQUEST_ERROR_MESSAGES : "handler_failed";
    super(REQUEST_ERROR_MESSAGES[safe]); this.name = "AtomicAgentError"; this.code = safe;
  }
}
export class SidecarExitedError extends Error {
  /** Raw stderr is withheld; retained only as an empty compatibility field. */
  readonly stderr = "";
  constructor(readonly exitCode: number | null, readonly signal: NodeJS.Signals | null, startFailed = false) {
    super(startFailed ? "Could not start the sidecar. Check the executable on PATH or pass binary explicitly." : "The sidecar process exited.");
    this.name = "SidecarExitedError";
  }
}
export interface SidecarConnectionOptions {
  binary: string; args: string[]; cwd?: string; env?: Record<string, string | undefined>;
  limits?: Partial<SdkLimits>;
  /** @internal */ onFailure?: (error: Error) => void;
}
type Pending = { type: HostRequestType; resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const launchSecret = (key: string): boolean => ["ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_TOKEN"].includes(key.toUpperCase());
/** Stdio does not consume serve-owner/launch credentials. Never mutate the parent. */
function sidecarEnvironment(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = Object.create(null);
  for (const [key, value] of Object.entries(process.env)) if (!launchSecret(key)) result[key] = value;
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined && typeof value !== "string") throw new SdkError("invalid_options");
    if (launchSecret(key)) {
      if (value !== undefined) throw new SdkError("invalid_options");
    } else result[key] = value;
  }
  return result;
}
/** Freeze the queued operation's JSON value within one wire-frame budget. */
export function snapshotPayload<T>(value: T, maxBytes: number): T {
  let json: string;
  try { json = JSON.stringify(value); } catch { throw new SdkError("invalid_options"); }
  if (typeof json !== "string") throw new SdkError("invalid_options");
  // The fixed envelope (UUID, kind and method name) occupies less than 256 bytes.
  if (Buffer.byteLength(json) > maxBytes - 256) throw new SdkError("protocol_error");
  return JSON.parse(json) as T;
}
export class SidecarConnection {
  readonly limits: Readonly<SdkLimits>;
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = Buffer.alloc(0);
  private stderrTail = Buffer.alloc(0);
  private readonly pending = new Map<string, Pending>();
  private readonly listeners = new Set<(event: AgentEvent) => void>();
  private failure: Error | undefined;
  private exitPromise: Promise<void> | undefined;
  private didExit = false;
  private closePromise: Promise<void> | undefined;
  private shutdownSent = false;
  private starting = false;
  constructor(private readonly options: SidecarConnectionOptions) { this.limits = resolveLimits(options.limits); }
  get isRunning(): boolean { return this.child !== null && !this.failure && !this.didExit; }
  get error(): Error | undefined { return this.failure; }
  start(): void {
    if (this.failure) throw this.failure;
    if (this.child) return;
    if (this.starting) throw new SdkError("invalid_options");
    // Reserve ownership before any caller getter/iterator can reenter start().
    this.starting = true;
    try { this.launch(); } finally { this.starting = false; }
  }
  private ensureLaunchAllowed(): void {
    if (this.failure) throw this.failure;
    if (Object.keys(process.env).some(key => key.toUpperCase() === "ATOMIC_AGENT_TOOL_CHILD" && process.env[key] !== undefined)) {
      const error = new SdkError("tool_child"); this.fail(error); throw error;
    }
  }
  private launch(): void {
    this.ensureLaunchAllowed();
    let binary: string, args: string[], cwd: string | undefined, childEnv: NodeJS.ProcessEnv, node: boolean;
    try {
      const { binary: inputBinary, args: inputArgs, cwd: inputCwd, env } = this.options;
      if (typeof inputBinary !== "string" || !Array.isArray(inputArgs) || (inputCwd !== undefined && typeof inputCwd !== "string")) throw new SdkError("invalid_options");
      binary = inputBinary; cwd = inputCwd; node = /\.(c|m)?js$/i.test(binary);
      childEnv = sidecarEnvironment(env);
      args = node ? [binary, ...inputArgs] : [...inputArgs];
      if (args.some(value => typeof value !== "string")) throw new SdkError("invalid_options");
    } catch {
      const error = this.failure ?? new SdkError("invalid_options"); this.fail(error); throw error;
    }
    // From here spawn sees only our snapshots of primitive launch values.
    // A close/failure or marker introduced by caller code takes precedence.
    this.ensureLaunchAllowed();
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(node ? process.execPath : binary, args, {
        cwd, env: childEnv, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
      });
    } catch {
      const error = new SidecarExitedError(null, null, true); this.fail(error); throw error;
    }
    this.child = child;
    child.stdout.on("data", (chunk: Buffer) => this.ingest(chunk));
    child.stdout.on("end", () => { if (this.buffer.length) this.fail(new SdkError("protocol_error")); });
    child.stderr.on("data", (chunk: Buffer) => { this.stderrTail = Buffer.from(Buffer.concat([this.stderrTail, chunk]).subarray(-8192)); });
    child.stdin.on("error", () => this.fail(new SidecarExitedError(null, null)));
    this.exitPromise = new Promise(resolve => {
      child.once("error", () => { this.didExit = true; this.fail(new SidecarExitedError(null, null, true)); resolve(); });
      child.once("close", (code, signal) => {
        this.didExit = true; this.fail(new SidecarExitedError(code, signal)); this.stderrTail = Buffer.alloc(0); resolve();
      });
    });
  }
  onEvent(listener: (event: AgentEvent) => void): () => void {
    if (this.failure) throw this.failure;
    if (this.listeners.size >= this.limits.maxPendingRequests) throw new SdkError("request_limit");
    this.listeners.add(listener); return () => { this.listeners.delete(listener); };
  }
  request<TResult = unknown, TPayload = unknown>(type: HostRequestType, payload: TPayload): Promise<TResult> {
    try { this.start(); } catch (error) { return Promise.reject(error); }
    if (this.failure) return Promise.reject(this.failure);
    if (!HOST_REQUEST_TYPES.includes(type)) {
      return Promise.reject(new SdkError("invalid_options"));
    }
    if (this.pending.size >= this.limits.maxPendingRequests) {
      const error = new SdkError("request_limit"); this.fail(error); return Promise.reject(error);
    }
    const id = randomUUID();
    let frame: string;
    try { frame = JSON.stringify({ kind: "request", id, type, payload }) + "\n"; }
    catch { return Promise.reject(new SdkError("invalid_options")); }
    if (this.failure) return Promise.reject(this.failure);
    if (Buffer.byteLength(frame) > this.limits.maxFrameBytes) return Promise.reject(new SdkError("protocol_error"));
    // Validate the one serialization that will actually be written. Hooks and
    // getters are never run a second time; later caller mutations cannot change it.
    let wire: unknown;
    try { wire = JSON.parse(frame); } catch { return Promise.reject(new SdkError("invalid_options")); }
    if (!record(wire) || !Object.hasOwn(wire, "kind") || !Object.hasOwn(wire, "id") || !Object.hasOwn(wire, "type")
      || wire.kind !== "request" || wire.id !== id || wire.type !== type) return Promise.reject(new SdkError("invalid_options"));
    const serializedPayload = Object.hasOwn(wire, "payload") ? wire.payload : undefined;
    if (type === "approval_response" && (!record(serializedPayload) || Object.hasOwn(serializedPayload, "grant") || Object.hasOwn(serializedPayload, "grantHost"))) {
      return Promise.reject(new SdkError("invalid_options"));
    }
    // Serialization hooks can reenter this connection, filling capacity.
    if (this.pending.size >= this.limits.maxPendingRequests) {
      const error = new SdkError("request_limit"); this.fail(error); return Promise.reject(error);
    }
    return new Promise<TResult>((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new SdkError("request_timeout")), this.limits.requestTimeoutMs);
      this.pending.set(id, { type, resolve: resolve as (v: unknown) => void, reject, timer });
      if (type === "shutdown") this.shutdownSent = true;
      this.child!.stdin.write(frame, error => { if (error) this.fail(new SidecarExitedError(null, null)); });
    });
  }
  close(timeoutMs = 5000): Promise<void> {
    if (!this.closePromise) this.closePromise = this.stop(Number.isFinite(timeoutMs) ? Math.max(1, Math.min(60_000, timeoutMs)) : 5000);
    return this.closePromise;
  }
  private async stop(timeoutMs: number): Promise<void> {
    this.fail(new SdkError("closed"), false);
    if (!this.child || this.didExit) return;
    // Reserve one small control frame for teardown, even when pending capacity
    // was exhausted. The fork still owns cancellation and worker shutdown.
    const shutdown = !this.shutdownSent && !this.child.stdin.destroyed && !this.child.stdin.writableEnded;
    if (shutdown) this.shutdownSent = true;
    this.child.stdin.end(shutdown ? JSON.stringify({ kind: "request", id: randomUUID(), type: "shutdown", payload: {} }) + "\n" : undefined);
    if (await this.waitExit(timeoutMs)) return;
    this.child.kill("SIGTERM");
    if (await this.waitExit(timeoutMs)) return;
    this.child.kill("SIGKILL");
    if (!await this.waitExit(timeoutMs)) throw new SidecarExitedError(null, null);
  }
  private async waitExit(ms: number): Promise<boolean> {
    if (!this.exitPromise || this.didExit) return true;
    let timer: NodeJS.Timeout | undefined;
    const result = await Promise.race([this.exitPromise.then(() => true), new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), ms); })]);
    clearTimeout(timer); return result;
  }
  private fail(error: Error, kill = true): void {
    if (this.failure) return;
    this.failure = error; this.buffer = Buffer.alloc(0);
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear(); this.listeners.clear();
    try { this.options.onFailure?.(error); } catch { /* Observers cannot prevent teardown. */ }
    if (kill && this.child && !this.didExit) void this.close(5000).catch(() => {});
  }
  private ingest(chunk: Buffer): void {
    if (this.failure) return;
    let offset = 0;
    while (offset < chunk.length) {
      const newline = chunk.indexOf(10, offset);
      const end = newline < 0 ? chunk.length : newline;
      if (this.buffer.length + end - offset > this.limits.maxFrameBytes) { this.fail(new SdkError("protocol_error")); return; }
      this.buffer = Buffer.concat([this.buffer, chunk.subarray(offset, end)]);
      offset = end + 1;
      if (newline < 0) return;
      const line = this.buffer.toString("utf8"); this.buffer = Buffer.alloc(0);
      if (!line.trim()) continue;
      // Preserve upstream's bounded boot-log tolerance. A JSON-looking
      // malformed frame is fatal; arbitrary text is never retained.
      if (!/^[\s]*[\[{]/.test(line)) continue;
      try { this.dispatch(JSON.parse(line)); }
      catch { this.fail(new SdkError("protocol_error")); }
      if (this.failure) return;
    }
  }
  private dispatch(message: unknown): void {
    if (!record(message) || typeof message.id !== "string") throw new SdkError("protocol_error");
    if (message.kind === "response") {
      if (typeof message.correlationId !== "string" || typeof message.ok !== "boolean") throw new SdkError("protocol_error");
      const pending = this.pending.get(message.correlationId);
      if (!pending) return;
      this.pending.delete(message.correlationId); clearTimeout(pending.timer);
      if (message.ok) pending.resolve(message.payload);
      else pending.reject(new AtomicAgentError(pending.type, record(message.error) ? message.error.code : undefined));
    } else if (message.kind === "event") {
      if (!SIDECAR_EVENT_TYPES.includes(message.type as never) || !record(message.payload)) throw new SdkError("protocol_error");
      for (const listener of [...this.listeners]) listener(message as unknown as AgentEvent);
    } else throw new SdkError("protocol_error");
  }
}
