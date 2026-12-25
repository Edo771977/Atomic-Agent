import { parentPort, workerData } from "node:worker_threads";
import { docxWarning, officeDiagnostic, slideWarning } from "./office-diagnostics.js";
import { OfficeZipError } from "../ooxml/office-zip-error.js";
import type { DocumentJob, DocumentResult } from "./document-extraction.js";
import { emlExtractor, mboxExtractor } from "./extractors/email-extractor.js";
import { pdfDiagnostic, pdfExtractor } from "./extractors/pdf-extractor.js";
import { htmlExtractor } from "./extractors/html-extractor.js";
import { InvalidMessage, msgExtractor } from "./extractors/msg-extractor.js";

const extractors = { pdf: pdfExtractor, html: htmlExtractor, eml: emlExtractor, mbox: mboxExtractor, msg: msgExtractor };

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

async function resolveExtractor(format: DocumentJob["format"]) {
  switch (format) {
    case "docx":
      return (await import("./extractors/docx-extractor.js")).docxExtractor;
    case "doc":
      return (await import("./extractors/doc-extractor.js")).docExtractor;
    case "xlsx":
      return (await import("./extractors/xlsx-extractor.js")).xlsxExtractor;
    case "rtf":
      return (await import("./extractors/rtf-extractor.js")).rtfExtractor;
    case "odt":
      return (await import("./extractors/odt-extractor.js")).odtExtractor;
    case "pptx":
      return (await import("./extractors/pptx-extractor.js")).pptxExtractor;
    case "ods":
      return (await import("./extractors/ods-extractor.js")).odsExtractor;
    case "odp":
      return (await import("./extractors/odp-extractor.js")).odpExtractor;
    case "epub":
      return (await import("./extractors/epub-extractor.js")).epubExtractor;
    default:
      return extractors[format];
  }
}

async function execute({ format, data, ...options }: DocumentJob): Promise<DocumentResult> {
  const bytes = Buffer.from(data.buffer);
  try {
    const extract = await resolveExtractor(format);
    const result = await extract({
      ...options, data: bytes, sourcePath: "",
      onExcerpt: text => parentPort!.postMessage({ excerpt: text.slice(0, 16_384) }),
    });
    if (format === "docx") result.warnings = result.warnings.map(docxWarning);
    if (format === "pptx") result.warnings = result.warnings.map(slideWarning);
    return result;
  } catch (error) {
    // A stack overflow can reach this catch before the isolate exits.
    if (error instanceof RangeError && error.message === "Maximum call stack size exceeded") throw error;
    if (error instanceof InvalidMessage && typeof error.cause === "string") {
      return { invalidMsg: error.cause };
    }
    let reason: string | undefined;
    if (error instanceof Error) {
      if (format === "pdf") reason = pdfDiagnostic(error);
      else if (format === "epub") reason = zipDiagnostic(error);
      else if (!(format in extractors)) reason = officeDiagnostic(format, bytes, error, zipDiagnostic(error));
    }
    return { readerError: reason ?? "The document could not be read." };
  }
}

execute(workerData).then(result => parentPort!.postMessage({ result }));
