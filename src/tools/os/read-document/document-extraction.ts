import { isMarkedAsUntransferable } from "node:worker_threads";
import { ExtractionPool, workerEntry } from "../extraction-pool.js";
import type { DocumentFormat, ExtractorInput, ExtractResult } from "./extractors/extractor-types.js";

declare const __DOCUMENT_WORKER_SOURCE__: string;

const office = ["docx", "xlsx", "pptx", "odt", "ods", "odp", "rtf", "doc"] as const;
const formats = ["html", "eml", "mbox", "msg", "epub", ...office] as const;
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
  const hint = format === "epub" || format === "mbox" || format === "pptx" ? " Try pagesFrom, pagesTo or maxPages."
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

// XML trees and workbook models can occupy much more than the ZIP size.
// Match a desktop Node heap, with extra room for Mammoth's intermediate
// trees (1.3M paragraphs). Only the high-water mark is bounded, not reserved.
function officeLimits(format: WorkerFormat) {
  if (!office.some(value => value === format)) return undefined;
  return { maxOldGenerationSizeMb: format === "docx" ? 6144 : 4096, stackSizeMb: 8 };
}

const DEADLINE_MS = 120_000;
interface Hooks {
  entry?: () => string | undefined;
  onExcerpt?: () => void;
}

export class DocumentExtraction {
  private readonly pool = new ExtractionPool(2, {
    // Pending requests hold metadata only. Leave room for several Fusion
    // turns without retaining an unlimited number of callers.
    limit: 32, full: () => new InterruptedRead("Document reader busy. Please retry after another read finishes."),
  });
  constructor(private readonly hooks: Hooks = {}) {}

  shutdown() { this.pool.shutdown(); }

  read(format: WorkerFormat, signal: AbortSignal, load: (signal: AbortSignal) => Promise<ExtractorInput>) {
    return this.pool.slot(signal, async stop => {
      const input = await interruptible(stop, () => load(stop));
      const { maxBytes, pagesFrom, pagesTo, maxPages, pageSeparators, includeTables, sheets } = input;
      const data = owned(input.data);
      const job: DocumentJob = { format, data, maxBytes, pagesFrom, pagesTo, maxPages, pageSeparators, includeTables,
        sheets: format === "xlsx" || format === "ods" ? sheets : undefined };
      let excerpt: string | undefined;
      const outcome = await this.pool.run<DocumentResult>(
        () => this.hooks.entry?.() ?? workerEntry(import.meta.url, "./document-worker",
          typeof __DOCUMENT_WORKER_SOURCE__ === "undefined" ? undefined : __DOCUMENT_WORKER_SOURCE__),
        job, stop, performance.now() + DEADLINE_MS, update => {
          excerpt = update.excerpt;
          this.hooks.onExcerpt?.();
        }, [data.buffer], officeLimits(format),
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
      const warning = interruption(format, outcome.status);
      if (!excerpt) throw new InterruptedRead(warning);
      return { format, text: excerpt, truncated: true, warnings: [warning] };
    });
  }
}
