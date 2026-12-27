import { retainToolOutput, type CompressedToolResult } from "../compressor/result-compressor.js";
import { maskSecretsDeep, type KnownSecret } from "../error-reporting/secret-detector.js";

export function isHeadRead(name: string): boolean {
  return name === "os.clipboard.read" || name === "os.git.diff" ||
    name === "os.git.show" || name === "os.git.blame";
}

/** Count UTF-16 units on the masked text, including any blank lines. */
function readPrefix(text: string, cap: number, total = text.length): string {
  if (total <= cap && text.length === total) return text;
  const marker = (hidden: number) => "\n… [" + hidden + " chars cut]";
  let end = Math.min(text.length, cap - marker(total).length);
  if (end > 0 && /[\ud800-\udbff]/.test(text[end - 1]!)) end--;
  return text.slice(0, end) + marker(total - end);
}

/** Leave room for the native message's suffix only on clipped reads. */
export function clipboardPrefix(text: string, cap: number, total = text.length): string {
  return total <= cap ? text : readPrefix(text, cap - " (truncated)".length, total);
}

/** Use the intact masked source before the spill notice is prepended. */
export function localReadPreview(result: CompressedToolResult, known: readonly KnownSecret[]): CompressedToolResult {
  if (result.status !== "ok" || result.fullOutput === undefined) return result;
  const text = result.fullOutput.replace(/\r\n/g, "\n");
  const clipboard = result.tool === "os.clipboard.read";
  const details = clipboard ? { ...result.details, maskedChars: text.length } : maskSecretsDeep(result.details, known);
  // Keep the Git tools' existing line and character budgets. Leave
  // room for the notice even when only a short last line is omitted.
  const cap = clipboard ? 8000 : 64 * 1024;
  let prefix = text;
  if (!clipboard) {
    let line = 0;
    for (let i = 0; i < Math.min(cap, text.length - 1); i++) {
      if (text[i] === "\n" && ++line === 4000) {
        prefix = text.slice(0, i);
        break;
      }
    }
  }
  const summary = clipboard ? clipboardPrefix(text, cap)
    : readPrefix(prefix, prefix === text ? cap : Math.min(cap, text.length - 1), text.length);
  return retainToolOutput(result, { ...result, details, summary, truncated: summary !== text || result.fullOutputTruncated === true });
}
