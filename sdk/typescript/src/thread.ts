import type { AgentEvent, ApprovalRequestPayload, ApprovalResponsePayload, SendMessagePayload, SendMessageResult } from "./protocol.js";
import type { SidecarConnection } from "./transport.js";
import { snapshotPayload } from "./transport.js";
import { abortError, OperationQueue, SdkError } from "./limits.js";

/** Only explicit once-only decisions; remembered grants are not supported. */
export type ApprovalDecision = boolean | Omit<ApprovalResponsePayload, "approvalId" | "grant" | "grantHost">;
export type ApprovalHandler = (request: ApprovalRequestPayload, context: { signal: AbortSignal }) => ApprovalDecision | Promise<ApprovalDecision>;
export interface RunOptions { maxSteps?: number; director?: string; worker?: string; reviewer?: string; signal?: AbortSignal }
export interface RunResult { finalResponse: string; reason: string; turnCount: number; stepCount: number; events: AgentEvent[] }
export interface StreamedRun { events: AsyncIterable<AgentEvent>; result: Promise<RunResult> }
export interface ThreadContext {
  connection: SidecarConnection; queue: OperationQueue;
  onApprovalRequest: ApprovalHandler | undefined;
  isCurrent: (thread: Thread) => boolean; ensureOpen: () => void;
  /** Outstanding external callbacks keep their slot until they actually settle. */
  acquireApproval: () => (() => void) | undefined;
}
export class Thread {
  private active: { cancel: () => Promise<boolean> } | undefined;
  constructor(readonly id: string, readonly workingDir: string, private readonly ctx: ThreadContext) {}
  async run(prompt: string, options: RunOptions = {}): Promise<RunResult> {
    const streamed = this.runStreamed(prompt, options);
    for await (const event of streamed.events) void event;
    return streamed.result;
  }
  runStreamed(prompt: string, options: RunOptions = {}): StreamedRun {
    const returned = new AbortController();
    const signal = options.signal ? AbortSignal.any([options.signal, returned.signal]) : returned.signal;
    const channel = new EventChannel<AgentEvent>(this.ctx.connection.limits.maxBufferedEvents,
      this.ctx.connection.limits.maxBufferedEventBytes, () => returned.abort());
    let result: Promise<RunResult>;
    try {
      if (typeof prompt !== "string") throw new SdkError("invalid_options");
      const payload = snapshotPayload({ sessionId: this.id, text: prompt,
        ...(options.maxSteps === undefined ? {} : { maxSteps: options.maxSteps }),
        ...(options.director === undefined ? {} : { director: options.director }),
        ...(options.worker === undefined ? {} : { worker: options.worker }),
        ...(options.reviewer === undefined ? {} : { reviewer: options.reviewer }),
      }, this.ctx.connection.limits.maxFrameBytes);
      result = this.ctx.queue.enqueue(() => this.execute(payload, signal, channel), signal);
    } catch (error) { result = Promise.reject(error); }
    result.catch(error => channel.end(error));
    return { events: channel, result };
  }
  async steer(text: string): Promise<boolean> {
    this.assertUsable();
    if (!this.active) return false;
    const response = await this.ctx.connection.request<{ steered: boolean }>("steer_message", { sessionId: this.id, text });
    return response.steered;
  }
  async cancel(): Promise<boolean> { this.assertUsable(); return this.active?.cancel() ?? false; }
  async getSession(): Promise<unknown> {
    this.assertUsable(); return this.ctx.connection.request("get_session", { sessionId: this.id });
  }
  private assertUsable(): void {
    this.ctx.ensureOpen();
    if (!this.ctx.isCurrent(this)) throw new SdkError("thread_replaced");
  }
  private async execute(payload: SendMessagePayload, signal: AbortSignal, channel: EventChannel<AgentEvent>): Promise<RunResult> {
    this.assertUsable();
    if (signal.aborted) throw abortError();
    const connection = this.ctx.connection;
    const limits = connection.limits;
    let live = true;
    let cancelled = false;
    let failure: Error | undefined;
    let cancelPromise: Promise<boolean> | undefined;
    const lifetime = new AbortController();
    const events: AgentEvent[] = [];
    const seenApprovals = new Set<string>();
    let bytes = 0;
    let finalResponse = "";
    const cancel = (): Promise<boolean> => {
      if (!live) return Promise.resolve(false);
      cancelled = true; lifetime.abort();
      cancelPromise ??= connection.request<{ cancelled: boolean }>("cancel", { sessionId: this.id }).then(r => r.cancelled);
      cancelPromise.catch(() => {});
      return cancelPromise;
    };
    const failRun = (error: Error): void => {
      failure ??= error;
      events.length = 0; channel.end(error);
      void cancel();
    };
    const active = { cancel };
    this.active = active;
    const onAbort = (): void => { void cancel(); };
    const unsubscribe = connection.onEvent(event => {
      if (!live || cancelled || failure) return;
      const owner = (event.payload as { sessionId?: unknown }).sessionId;
      if (typeof owner === "string" && owner !== this.id) return;
      const size = Buffer.byteLength(JSON.stringify(event));
      if (events.length >= limits.maxRunEvents || bytes + size > limits.maxRunEventBytes || !channel.push(event, size)) {
        failRun(new SdkError("event_limit")); return;
      }
      events.push(event); bytes += size;
      if (event.type === "assistant_reply" && !event.payload.progressNote) finalResponse = event.payload.text;
      if (event.type === "approval_request" && !cancelled) {
        const request = event.payload;
        if (owner !== this.id || typeof request.approvalId !== "string" || !request.approvalId) { failRun(new SdkError("protocol_error")); return; }
        if (seenApprovals.has(request.approvalId)) return;
        if (seenApprovals.size >= limits.maxApprovalsPerRun) { failRun(new SdkError("event_limit")); return; }
        seenApprovals.add(request.approvalId);
        this.answerApproval(request, lifetime.signal, () => live && !cancelled && !connection.error);
      }
    });
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      if (signal.aborted) throw abortError();
      const response = await connection.request<SendMessageResult>("send_message", payload);
      // The response can arrive before a cancel is processed. Do not let
      // its late abort reach the next owner's signal.
      if (cancelPromise) await cancelPromise;
      if (failure) throw failure;
      if (!response || typeof response.reason !== "string" || !Number.isSafeInteger(response.turnCount) || !Number.isSafeInteger(response.stepCount)) throw new SdkError("protocol_error");
      channel.end();
      return { finalResponse, ...response, events };
    } catch (error) {
      if (cancelPromise) await cancelPromise.catch(() => {});
      const closed = failure ?? (error instanceof Error ? error : new SdkError("protocol_error"));
      events.length = 0; channel.end(closed); throw closed;
    } finally {
      live = false; lifetime.abort(); unsubscribe(); signal.removeEventListener("abort", onAbort);
      if (this.active === active) this.active = undefined;
    }
  }
  private answerApproval(request: ApprovalRequestPayload, signal: AbortSignal, isLive: () => boolean): void {
    const connection = this.ctx.connection;
    const release = this.ctx.acquireApproval();
    const handler = this.ctx.onApprovalRequest;
    let answered = false;
    const cleanup = (): void => { clearTimeout(timer); signal.removeEventListener("abort", onAbort); };
    const onAbort = (): void => { answered = true; cleanup(); };
    const answer = (decision: unknown): void => {
      if (answered) return;
      answered = true; cleanup();
      if (!isLive()) return;
      let fields: Omit<ApprovalResponsePayload, "approvalId"> = { approved: false };
      try {
        if (typeof decision === "boolean") fields = { approved: decision };
        else if (decision && typeof decision === "object" && !Array.isArray(decision)) {
          const value = decision as Record<string, unknown>;
          if (Object.keys(value).every(key => ["approved", "reason", "answer"].includes(key)) && typeof value.approved === "boolean") {
            fields = { approved: value.approved,
              ...(typeof value.reason === "string" ? { reason: value.reason } : {}),
              ...(value.answer && typeof value.answer === "object" ? { answer: value.answer as ApprovalResponsePayload["answer"] } : {}) };
          }
        }
      } catch { fields = { approved: false }; }
      let payload: ApprovalResponsePayload;
      try { payload = snapshotPayload({ approvalId: request.approvalId, ...fields }, connection.limits.maxFrameBytes); }
      catch { payload = { approvalId: request.approvalId, approved: false }; }
      void connection.request("approval_response", payload).catch(() => {});
    };
    const timer = setTimeout(() => answer(false), connection.limits.requestTimeoutMs);
    signal.addEventListener("abort", onAbort, { once: true });
    if (!handler || !release) { release?.(); answer(false); return; }
    Promise.resolve().then(() => {
      if (signal.aborted || !isLive()) return undefined;
      return handler(request, { signal });
    }).then(answer, () => answer(false)).finally(release).catch(() => {});
  }
}

class EventChannel<T> implements AsyncIterable<T> {
  private items: Array<{ value: T; size: number }> = [];
  private bytes = 0;
  private waiter: { resolve: (value: IteratorResult<T>) => void; reject: (error: Error) => void } | undefined;
  private done = false;
  private error: Error | undefined;
  constructor(private readonly maxItems: number, private readonly maxBytes: number, private readonly onReturn: () => void) {}
  push(value: T, size: number): boolean {
    if (this.done) return true;
    if (this.waiter) { const waiter = this.waiter; this.waiter = undefined; waiter.resolve({ value, done: false }); }
    else {
      if (this.items.length >= this.maxItems || this.bytes + size > this.maxBytes) return false;
      this.items.push({ value, size }); this.bytes += size;
    }
    return true;
  }
  end(error?: Error): void {
    if (this.done) return;
    this.done = true; this.error = error;
    if (error) { this.items.length = 0; this.bytes = 0; }
    if (this.waiter) {
      const waiter = this.waiter; this.waiter = undefined;
      if (error) { this.error = undefined; waiter.reject(error); }
      else waiter.resolve({ value: undefined, done: true });
    }
  }
  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item) { this.bytes -= item.size; return Promise.resolve({ value: item.value, done: false }); }
        if (this.error) { const error = this.error; this.error = undefined; return Promise.reject(error); }
        if (this.done) return Promise.resolve({ value: undefined, done: true });
        if (this.waiter) return Promise.reject(new SdkError("invalid_options"));
        return new Promise<IteratorResult<T>>((resolve, reject) => { this.waiter = { resolve, reject }; });
      },
      return: () => { this.items.length = 0; this.bytes = 0; this.end(); this.onReturn(); return Promise.resolve({ value: undefined, done: true }); },
    };
  }
}
