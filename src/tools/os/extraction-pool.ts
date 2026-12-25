import { Worker } from "node:worker_threads";

export function workerEntry(moduleUrl: string, name: string, embedded?: string): URL | string {
  if (embedded !== undefined) return embedded;
  if (moduleUrl.endsWith(".js")) return new URL(name + ".js", moduleUrl);
  // Node's native TS loader handles the source checkout. Map the project's
  // relative .js specifiers only inside the worker, never in dependencies.
  const entry = new URL(name + ".ts", moduleUrl);
  const root = new URL("../../../", moduleUrl);
  return `
    require("node:module").registerHooks({
      resolve(name, context, next) {
        if (context.parentURL?.startsWith(${JSON.stringify(root.href)}) &&
            name.startsWith(".") && name.endsWith(".js")) {
          return next(name.slice(0, -3) + ".ts", context);
        }
        return next(name, context);
      }
    });
    import(${JSON.stringify(entry.href)});
  `;
}

type Outcome<T> = { status: "completed"; result: T } | { status: "timeout" | "failed" };

/** Runtime-owned FIFO. Reserve before loading input and release only after termination. */
export class ExtractionPool {
  private readonly closing = new AbortController();
  private readonly waiting = new Set<() => void>();
  private active = 0;

  constructor(
    private readonly concurrency: number,
    private readonly queue?: { limit: number; full: () => Error },
  ) {}

  shutdown(): void {
    this.closing.abort();
  }

  async slot<T>(signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const stop = AbortSignal.any([signal, this.closing.signal]);
    stop.throwIfAborted();
    if (this.active >= this.concurrency) {
      if (this.queue && this.waiting.size >= this.queue.limit) throw this.queue.full();
      await new Promise<void>((resolve, reject) => {
        const resume = () => {
          stop.removeEventListener("abort", cancel);
          resolve();
        };
        const cancel = () => {
          this.waiting.delete(resume);
          reject(stop.reason);
        };
        this.waiting.add(resume);
        stop.addEventListener("abort", cancel, { once: true });
      });
    } else {
      this.active++;
    }
    try {
      stop.throwIfAborted();
      const result = await work(stop);
      stop.throwIfAborted();
      return result;
    } finally {
      const next = this.waiting.values().next().value;
      if (next) {
        this.waiting.delete(next);
        next();
      } else {
        this.active--;
      }
    }
  }

  async run<Result, Update = { excerpt?: string }>(
    getEntry: () => URL | string, job: unknown, signal: AbortSignal, until: number,
    progress?: (message: Update, reply: (value: unknown) => void, cancel: () => void) => void,
    transferList: ArrayBuffer[] = [],
    limits?: { maxOldGenerationSizeMb: number; stackSizeMb: number },
  ): Promise<Outcome<Result>> {
    signal.throwIfAborted();
    if (performance.now() >= until) return { status: "timeout" };
    let worker: Worker;
    try {
      const entry = getEntry();
      worker = new Worker(entry, {
        eval: typeof entry === "string", workerData: job, transferList, env: {}, execArgv: [],
        stdout: true, stderr: true,
        resourceLimits: { maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 32, stackSizeMb: 4, ...limits },
      });
    } catch { return { status: "failed" }; }
    try {
      return await new Promise<Outcome<Result>>((resolve) => {
        let settled = false;
        const finish = (outcome: Outcome<Result>) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", cancel);
          clearTimeout(timer);
          resolve(outcome);
        };
        const cancel = () => finish({ status: "failed" });
        const timeout = () => finish({ status: "timeout" });
        const timer = setTimeout(timeout, Math.max(0, until - performance.now()));
        signal.addEventListener("abort", cancel, { once: true });
        worker.once("error", cancel);
        worker.once("exit", cancel);
        worker.on("message", message => {
          if (settled || signal.aborted) return cancel();
          if (performance.now() >= until) return timeout();
          if ("result" in message) return finish({ status: "completed", result: message.result });
          progress?.(message, value => { if (!settled) worker.postMessage(value); }, cancel);
        });
      });
    } finally {
      // Hold the slot until the isolate really is gone, including after an error.
      await worker.terminate().catch(() => {});
      signal.throwIfAborted();
    }
  }
}
