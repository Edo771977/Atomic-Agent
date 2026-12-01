import type { PingResult, StartSessionPayload, StartSessionResult } from "./protocol.js";
import { SidecarConnection, snapshotPayload } from "./transport.js";
import { Thread, type ApprovalHandler } from "./thread.js";
import { OperationQueue, SdkError, type SdkLimits } from "./limits.js";
export interface AtomicAgentOptions {
  binary?: string; args?: string[]; cwd?: string; env?: Record<string, string | undefined>;
  onApprovalRequest?: ApprovalHandler; limits?: Partial<SdkLimits>;
}
export interface StartThreadOptions {
  workingDir?: string; metadata?: Record<string, unknown>;
  capabilities?: { project?: boolean }; signal?: AbortSignal;
}
export const DEFAULT_SIDECAR_BINARY = "atomic-agent-sidecar";
export class AtomicAgent {
  private readonly connection: SidecarConnection;
  private readonly queue: OperationQueue;
  private current: Thread | null = null;
  private closed = false;
  private closing: Promise<void> | undefined;
  private approvalHandlers = 0;
  constructor(private readonly options: AtomicAgentOptions = {}) {
    this.connection = new SidecarConnection({ binary: options.binary ?? DEFAULT_SIDECAR_BINARY,
      args: options.args ?? [], cwd: options.cwd, env: options.env, limits: options.limits,
      onFailure: error => { this.current = null; this.queue.close(error); },
    });
    this.queue = new OperationQueue(this.connection.limits.maxQueuedRuns);
  }
  async ping(): Promise<PingResult> { this.ensureOpen(); return this.connection.request("ping", {}); }
  async startThread(options: StartThreadOptions = {}): Promise<Thread> {
    const payload: StartSessionPayload = snapshotPayload({ workingDir: options.workingDir ?? this.options.cwd ?? process.cwd(),
      ...(options.metadata ? { metadata: options.metadata } : {}),
      ...(options.capabilities ? { capabilities: options.capabilities } : {}) }, this.connection.limits.maxFrameBytes);
    const { workingDir } = payload;
    return this.queue.enqueue(async () => {
      this.ensureOpen(); this.current = null;
      const result = await this.connection.request<StartSessionResult>("start_session", payload);
      if (!result || typeof result.sessionId !== "string" || !result.sessionId) throw new SdkError("protocol_error");
      const thread = new Thread(result.sessionId, workingDir, {
        connection: this.connection, queue: this.queue, onApprovalRequest: this.options.onApprovalRequest,
        isCurrent: value => this.current === value, ensureOpen: () => this.ensureOpen(),
        acquireApproval: () => {
          if (this.approvalHandlers >= this.connection.limits.maxApprovalHandlers) return undefined;
          this.approvalHandlers++;
          return () => { this.approvalHandlers--; };
        },
      });
      this.current = thread; return thread;
    }, options.signal);
  }
  close(timeoutMs = 5000): Promise<void> {
    this.closing ??= this.stop(timeoutMs); return this.closing;
  }
  private async stop(timeoutMs: number): Promise<void> {
    timeoutMs = Number.isFinite(timeoutMs) ? Math.max(1, Math.min(60_000, timeoutMs)) : 5000;
    this.closed = true; this.current = null; this.queue.close(new SdkError("closed"));
    if (this.connection.isRunning) {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([this.connection.request("shutdown", {}), new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(1, Math.min(60_000, timeoutMs))); })]);
      } catch { /* Closing an already failed process is still idempotent. */ }
      finally { clearTimeout(timer); }
    }
    await this.connection.close(timeoutMs);
  }
  private ensureOpen(): void {
    if (this.connection.error) throw this.connection.error;
    if (this.closed) throw new SdkError("closed");
  }
}
