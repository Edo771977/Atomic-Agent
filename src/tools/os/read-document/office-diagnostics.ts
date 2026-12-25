import { OfficeZipError } from "../ooxml/office-zip-error.js";
import { isCfb, openCfb } from "./extractors/cfb-reader.js";
import type { WorkerFormat } from "./document-extraction.js";

// Inspect only a failed OOXML read. A compound file alone is not evidence
// of password protection (it might just be an older Office document).
function encryptedPackage(data: Buffer): boolean {
  if (!isCfb(data)) return false;
  try {
    const file = openCfb(data);
    return file.child(file.root, "EncryptionInfo")?.type === "stream" &&
      file.child(file.root, "EncryptedPackage")?.type === "stream";
  } catch { return false; }
}

const known = new Set([
  "Unable to read this type of file",
  "Not a valid compound document",
  "Invalid Short Sector Allocation Table",
  "Invalid Open Office XML: missing content types",
  "Invalid textbox context",
  "Unparsed sprm",
  "Attempt to access memory outside buffer bounds",
  "end of central directory record signature not found",
  "Could not find main document part. Are you sure this is a valid .docx file?",
  "Could not find the body element: are you sure this is a docx file?",
]);

function xmlDiagnostic(message: string): string {
  const offset = /^readTagExp returned undefined at position (\d+)\./.exec(message);
  if (offset) return 'Invalid XML at position ' + offset[1] + '.';
  if (/^\d+:\d+: (?:disallowed character in attribute name|forward-slash in opening tag not followed by >|unclosed tag|unexpected close tag|unexpected end)\.$/.test(message)) return message;
  return "Invalid XML.";
}

export function officeDiagnostic(format: WorkerFormat, data: Buffer, error: Error, zip?: string): string | undefined {
  if (format === "docx" || format === "xlsx" || format === "pptx") {
    if (encryptedPackage(data)) return "Password-protected Office document (encrypted OLE package).";
  }
  if (error instanceof OfficeZipError) return error.packageDiagnostic;
  if (zip) return zip;
  const { message } = error;
  if (known.has(message) || /^Invalid code point -?\d{1,10}$/.test(message) ||
      /^compressed\/uncompressed size mismatch for stored file: \d+ != \d+$/.test(message) ||
      /^This does not seem to be a Word document: Invalid magic number: [0-9a-f]{1,4}$/.test(message)) return message;
  if (/^(?:\d+:\d+: |readTagExp |error: \[xmldom |fatalError: \[xmldom )/.test(message)) return xmlDiagnostic(message);
  if (format === "doc") return "Invalid Word document.";
  if (format === "rtf") return "Invalid RTF document.";
  return "Invalid " + format.toUpperCase() + " document structure.";
}

// These two extractors can also put library diagnostics in successful
// results. Never pass through parser context, paths or arbitrary style names.
export function slideWarning(warning: string): string {
  const slide = /^(slide \d+: failed to parse) \((.*)\)$/s.exec(warning);
  // Only parse failures contain library text. Other messages are constants
  // from the slide reader, including "no slides found".
  return slide ? slide[1] + " (" + xmlDiagnostic(slide[2]!) + ")" : warning;
}

export function docxWarning(warning: string): string {
  if (/^warning: (?:An unrecognised element was ignored: w:(?:tblPrEx|proofErr|lastRenderedPageBreak)|Could not find image file for a:blip element|A v:imagedata element without a relationship ID was ignored|Ignoring complex field (?:end|separator) character without corresponding start character|unexpected non-(?:row element in table|cell element in table row), cell merging may be incorrect)$/.test(warning)) return warning;
  if (warning.startsWith("warning: An unrecognised element was ignored: ")) return "warning: An unrecognised element was ignored";
  if (warning.startsWith("warning: Unrecognised paragraph style: ")) return "warning: Unrecognised paragraph style";
  if (warning.startsWith("warning: Unrecognised run style: ")) return "warning: Unrecognised run style";
  return warning.startsWith("error:") ? "error: DOCX conversion error" : "warning: DOCX conversion warning";
}
