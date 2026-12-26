import { hash } from "node:crypto";
import { totalmem } from "node:os";
import { getHeapStatistics } from "node:v8";
import { isMarkedAsUntransferable } from "node:worker_threads";
import { ExtractionPool, workerEntry } from "../extraction-pool.js";
import type { DocumentFormat, ExtractorInput, ExtractResult } from "./extractors/extractor-types.js";

declare const __DOCUMENT_WORKER_SOURCE__: string;

const retryable = ["pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "rtf", "doc"] as const;
const formats = ["html", "eml", "mbox", "msg", "epub", ...retryable] as const;
export type WorkerFormat = typeof formats[number];
export function isWorkerFormat(format: DocumentFormat): format is WorkerFormat {
  return formats.some(value => value === format);
}

export type DocumentJob = Pick<ExtractorInput, "maxBytes" | "pagesFrom" | "pagesTo" | "maxPages" |
  "pageSeparators" | "includeTables" | "sheets"> & { format: WorkerFormat; data: Uint8Array<ArrayBuffer> };

export type DocumentResult = ExtractResult | { invalidMsg: string } | { readerError: string };

export class InterruptedRead extends Error {}

// A pending stat/open or kernel read need not finish before Stop returns.
// The I/O promise still owns its cleanup and never starts a worker itself.
export async function interruptible<T>(signal: AbortSignal, start: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let cancel!: () => void;
  const stopped = new Promise<never>((_, reject) => { cancel = () => reject(signal.reason); });
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const value = await Promise.race([start(), stopped]);
    signal.throwIfAborted();
    return value;
  } finally { signal.removeEventListener("abort", cancel); }
}

function interruption(format: WorkerFormat, status: "timeout" | "failed") {
  const hint = format === "epub" || format === "mbox" || format === "pptx" || format === "pdf" ? " Try pagesFrom, pagesTo or maxPages."
    : format === "eml" ? " Try pagesFrom or pagesTo." : " Try a smaller document.";
  const reason = status === "timeout" ? "Document reading was interrupted."
    : "The document could not be read within the worker's resource limits.";
  return reason + hint;
}

// The dispatcher owns fresh file buffers. Never transfer a shared slab or
// expose bytes outside a view. Node marks its pool as untransferable.
function owned(bytes: Buffer): Uint8Array<ArrayBuffer> {
  const buffer = bytes.buffer;
  return buffer instanceof ArrayBuffer && bytes.byteLength === buffer.byteLength && !isMarkedAsUntransferable(buffer)
    ? new Uint8Array(buffer) : new Uint8Array(bytes);
}

export function usesMemoryRetry(format: DocumentFormat): boolean {
  return retryable.some(value => value === format);
}

// Budget old space across both slots. One retry and one first attempt
// together can use at most 5/8 of effective RAM, even on a small host.
export function officeBudget(
  heap = getHeapStatistics().heap_size_limit, ram = totalmem(), container = process.constrainedMemory(),
) {
  const mb = Math.min(ram, container || ram) / 2 ** 20;
  const high = Math.floor(Math.min(heap / 2 ** 20, mb / 2, 4096));
  return { first: Math.floor(Math.min(high, mb / 8, 1024)), high };
}

// Approximate the main V8 stack (984 KiB) plus Node's worker reserve.
// More stack can change PDF layout on dense lines: a huge spread succeeds
// instead of triggering the existing stream-order fallback.
const PDF_STACK_MB = (984 + 192) / 1024;
const DEADLINE_MS = 120_000;
type Load = (signal: AbortSignal) => Promise<ExtractorInput>;
interface Hooks {
  entry?: () => string | undefined;
  onExcerpt?: () => void;
  budget?: ReturnType<typeof officeBudget>;
  onRetry?: () => void;
}

export class DocumentExtraction {
  private readonly pool = new ExtractionPool(2);
  private readonly retries = new ExtractionPool(1);
  private readonly budget;
  private admitted = 0;

  constructor(private readonly hooks: Hooks = {}) {
    this.budget = hooks.budget ?? officeBudget();
  }

  shutdown() {
    this.retries.shutdown();
    this.pool.shutdown();
  }

  async read(format: WorkerFormat, signal: AbortSignal, load: Load, cached?: () => ExtractResult | undefined): Promise<ExtractResult> {
    signal.throwIfAborted();
    // Count each request once across both queues, including the handoff.
    if (this.admitted >= 2 + 32) throw new InterruptedRead("Document reader busy. Please retry after another read finishes.");
    this.admitted++;
    try {
      const retryableRead = usesMemoryRetry(format);
      let remaining = DEADLINE_MS;
      let digest: string | undefined;
      const attempt = async (stop: AbortSignal, limit?: number) => {
        const start = performance.now();
        const input = retryableRead
          ? await loadForAttempt(stop, load, remaining, format)
          : await interruptible(stop, () => load(stop));
        // The loader has re-opened, checked and hashed the actual bytes
        // inside the same admission slot as an uncached read.
        const hit = cached?.();
        if (hit) return hit;
        if (retryableRead) {
          const current = hash("sha256", input.data);
          if (digest !== undefined && current !== digest) throw new InterruptedRead("Document changed during reading. Please retry.");
          digest = current;
        }
        const until = (retryableRead ? start : performance.now()) + remaining;
        const result = await this.extract(format, input, stop, until, limit);
        remaining = until - performance.now();
        return result;
      };

      const result = await this.pool.slot(signal, stop => attempt(stop, retryableRead ? this.budget.first : undefined));
      if (result) return result;
      if (remaining <= 0) throw new InterruptedRead(interruption(format, "timeout"));
      if (this.budget.high > this.budget.first) {
        this.hooks.onRetry?.();
        // Wait for exclusive access BEFORE taking a regular slot. Only
        // the digest and request metadata survive the failed attempt.
        const retry = await this.retries.slot(signal, exclusive =>
          this.pool.slot(exclusive, stop => attempt(stop, this.budget.high)));
        if (retry) return retry;
      }
      throw new InterruptedRead("This document requires too much memory. Try a smaller document.");
    } finally {
      this.admitted--;
    }
  }

  // Only a retryable worker OOM returns undefined. Excerpts are attempt-local.
  private async extract(
    format: WorkerFormat, input: ExtractorInput, stop: AbortSignal, until: number, limit?: number,
  ): Promise<ExtractResult | undefined> {
    const { maxBytes, pagesFrom, pagesTo, maxPages, pageSeparators, includeTables, sheets } = input;
    const data = owned(input.data);
    const job: DocumentJob = { format, data, maxBytes, pagesFrom, pagesTo, maxPages, pageSeparators, includeTables,
      sheets: format === "xlsx" || format === "ods" ? sheets : undefined };
    let excerpt: string | undefined;
    const outcome = await this.pool.run<DocumentResult>(
      () => this.hooks.entry?.() ?? workerEntry(import.meta.url, "./document-worker",
        typeof __DOCUMENT_WORKER_SOURCE__ === "undefined" ? undefined : __DOCUMENT_WORKER_SOURCE__),
      job, stop, until, update => {
        excerpt = update.excerpt;
        this.hooks.onExcerpt?.();
      }, [data.buffer], limit === undefined ? undefined : { maxOldGenerationSizeMb: limit, stackSizeMb: format === "pdf" ? PDF_STACK_MB : 8 },
    );
    stop.throwIfAborted();
    if (outcome.status === "completed") {
      const { result } = outcome;
      if ("invalidMsg" in result) {
        throw new Error(`os.fs.read_document: ${input.sourcePath} is not a readable Outlook .msg file (${result.invalidMsg})`);
      }
      if ("readerError" in result) throw new Error(result.readerError);
      return result;
    }
    if (outcome.status === "oom" && limit !== undefined) return undefined;
    const warning = interruption(format, outcome.status === "timeout" ? "timeout" : "failed");
    if (!excerpt) throw new InterruptedRead(warning);
    return { format, text: excerpt, truncated: true, warnings: [warning] };
  }
}

async function loadForAttempt(stop: AbortSignal, load: Load, remaining: number, format: WorkerFormat) {
  const timeout = AbortSignal.timeout(Math.ceil(remaining));
  const signal = AbortSignal.any([stop, timeout]);
  try {
    return await interruptible(signal, () => load(signal));
  } catch (error) {
    stop.throwIfAborted();
    if (timeout.aborted) throw new InterruptedRead(format === "pdf" ? interruption(format, "timeout") : "Document reading was interrupted.");
    throw error;
  }
}
