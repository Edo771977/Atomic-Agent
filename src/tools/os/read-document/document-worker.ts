import { parentPort, workerData } from "node:worker_threads";
import { OfficeZipError } from "../ooxml/office-zip-error.js";
import type { DocumentJob, DocumentResult } from "./document-extraction.js";
import { emlExtractor, mboxExtractor } from "./extractors/email-extractor.js";
import { htmlExtractor } from "./extractors/html-extractor.js";
import { InvalidMessage, msgExtractor } from "./extractors/msg-extractor.js";

const extractors = { html: htmlExtractor, eml: emlExtractor, mbox: mboxExtractor, msg: msgExtractor };

// JSZip has no error codes. Never forward a free-form suffix (some include
// archive contents), parser context, or the original error object.
function zipDiagnostic(error: Error): string | undefined {
  if (error instanceof OfficeZipError) return error.diagnostic;
  const { message } = error;
  if (message === "Encrypted zip are not supported") return message;
  const missing = "Can't find end of central directory : is this a zip file ?";
  if (message.startsWith(missing)) return missing;
  if (/^End of data reached \(data length = \d+, asked index = -?\d+\)\. Corrupted zip \?$/.test(message)) return message;
  if (/^(Corrupted zip|Bug or corrupted zip)/.test(message)) return "Corrupted ZIP archive.";
  return undefined;
}

async function execute({ format, data, ...options }: DocumentJob): Promise<DocumentResult> {
  try {
    const extract = format === "epub"
      ? (await import("./extractors/epub-extractor.js")).epubExtractor : extractors[format];
    return await extract({
      ...options, data: Buffer.from(data.buffer), sourcePath: "",
      onExcerpt: text => parentPort!.postMessage({ excerpt: text.slice(0, 16_384) }),
    });
  } catch (error) {
    // A stack overflow can reach this catch before the isolate exits.
    if (error instanceof RangeError && error.message === "Maximum call stack size exceeded") throw error;
    if (error instanceof InvalidMessage && typeof error.cause === "string") {
      return { invalidMsg: error.cause };
    }
    const reason = format === "epub" && error instanceof Error ? zipDiagnostic(error) : undefined;
    return { readerError: reason ?? "The document could not be read." };
  }
}

execute(workerData).then(result => parentPort!.postMessage({ result }));
