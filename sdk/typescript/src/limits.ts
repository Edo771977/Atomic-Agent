export interface SdkLimits {
  maxFrameBytes: number;
  maxPendingRequests: number;
  requestTimeoutMs: number;
  maxQueuedRuns: number;
  maxBufferedEvents: number;
  maxBufferedEventBytes: number;
  maxRunEvents: number;
  maxRunEventBytes: number;
  maxApprovalsPerRun: number;
  maxApprovalHandlers: number;
}
export const DEFAULT_LIMITS: Readonly<SdkLimits> = Object.freeze({
  maxFrameBytes: 1024 * 1024, maxPendingRequests: 64, requestTimeoutMs: 60_000,
  maxQueuedRuns: 32, maxBufferedEvents: 256, maxBufferedEventBytes: 2 * 1024 * 1024,
  maxRunEvents: 2048, maxRunEventBytes: 8 * 1024 * 1024,
  maxApprovalsPerRun: 64, maxApprovalHandlers: 8,
});
export type SdkErrorCode = "closed" | "thread_replaced" | "queue_limit" | "event_limit"
  | "protocol_error" | "request_limit" | "request_timeout" | "tool_child" | "invalid_options";
const MESSAGES: Record<SdkErrorCode, string> = {
  closed: "AtomicAgent is closed.", thread_replaced: "This thread was replaced by startThread().",
  queue_limit: "The SDK operation queue is full.", event_limit: "The SDK event limit was reached.",
  protocol_error: "Invalid or oversized sidecar protocol frame.", request_limit: "The SDK pending request limit was reached.",
  request_timeout: "The sidecar request deadline expired.", tool_child: "SDK sidecar launch is unavailable in agent tool children.",
  invalid_options: "Invalid SDK options or request parameters.",
};
export class SdkError extends Error {
  constructor(readonly code: SdkErrorCode) { super(MESSAGES[code]); this.name = "AtomicAgentSdkError"; }
}
export function resolveLimits(input: Partial<SdkLimits> = {}): Readonly<SdkLimits> {
  const result = { ...DEFAULT_LIMITS, ...input };
  for (const [key, value] of Object.entries(result)) {
    const ceiling = key.endsWith("Bytes") ? 64 * 1024 * 1024 : key === "requestTimeoutMs" ? 600_000 : 65_536;
    if (!Object.hasOwn(DEFAULT_LIMITS, key) || !Number.isSafeInteger(value) || value <= 0 || value > ceiling) throw new SdkError("invalid_options");
  }
  return Object.freeze(result);
}
export const abortError = (): DOMException => new DOMException("The queued SDK operation was cancelled.", "AbortError");

/** One client-side owner, including start_session barriers. No queued request is on the wire. */
export class OperationQueue {
  private waiting: Array<{ run: () => void; reject: (error: Error) => void; cleanup: () => void }> = [];
  private busy = false;
  private error: Error | undefined;
  constructor(private readonly maxWaiting: number) {}
  enqueue<T>(body: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.error) return Promise.reject(this.error);
    if (signal?.aborted) return Promise.reject(abortError());
    if (this.busy && this.waiting.length >= this.maxWaiting) return Promise.reject(new SdkError("queue_limit"));
    return new Promise<T>((resolve, reject) => {
      const cancel = (): void => {
        const index = this.waiting.indexOf(entry);
        if (index >= 0) { this.waiting.splice(index, 1); entry.cleanup(); reject(abortError()); }
      };
      const entry = {
        reject,
        cleanup: () => signal?.removeEventListener("abort", cancel),
        run: () => {
          entry.cleanup();
          if (signal?.aborted) { reject(abortError()); this.next(); return; }
          Promise.resolve().then(body).then(resolve, reject).finally(() => this.next());
        },
      };
      if (this.busy) { this.waiting.push(entry); signal?.addEventListener("abort", cancel, { once: true }); }
      else { this.busy = true; entry.run(); }
    });
  }
  close(error: Error): void {
    this.error ??= error;
    for (const entry of this.waiting.splice(0)) { entry.cleanup(); entry.reject(this.error); }
  }
  private next(): void {
    const entry = this.waiting.shift();
    if (entry) entry.run(); else this.busy = false;
  }
}
