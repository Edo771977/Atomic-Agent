import { setImmediate } from "node:timers/promises";
import { safeBoundary } from "../read-document/document-position.js";
import type { ReadArgs } from "./fs-read-contract.js";
import { lineCount, maskLines } from "./fs-read-scan.js";

const scanLimit = "16 MiB scan limit. Total lines unknown. Ask the user for a smaller file.";
const ask = "\n… [truncated] Ask the user for a shorter path or smaller selection.";

interface PageOptions {
  cloud: boolean;
  cap: number;
  changed: boolean;
  stable: boolean;
  signal: AbortSignal;
  partial: boolean;
  registered: boolean;
  mask: (text: string) => string;
}

export async function readPage(source: string, args: ReadArgs, options: PageOptions) {
  const { cloud, partial, registered, mask, changed } = options;
  const total = lineCount(source);
  const offset = args.offset ?? 1;
  const tail = offset < 0 && partial;
  const first = offset < 0 ? Math.max(1, total + offset + 1) : Math.max(1, offset);
  const range = args.offset !== undefined || args.limit !== undefined;
  const notice = (!options.stable ? "[File changed during reading. This snapshot may be inconsistent.]\n" :
    changed ? "[File changed. Line positions may have shifted. Restart without offset.]\n" : "") +
    (tail ? "[Total lines unknown. Counting from EOF.]\n" : "");
  const empty = (reason: string) => ({ summary: notice + reason, first, total, count: 0, cut: false });
  if (tail && -offset > total) return empty(scanLimit);
  if (first > total) {
    if (partial) return empty(scanLimit);
    return empty(offset > total && args.offset !== undefined ? "End of file (" + total + " lines)." : "");
  }
  if (args.limit === 0) return empty("No lines requested. File continues.");

  // Keep the entire credential context together. Yield around the
  // synchronous detector so Stop can run between the expensive phases.
  const large = source.length >= 256 * 1024;
  if (large) await setImmediate();
  options.signal.throwIfAborted();
  const text = maskLines(source, mask);
  if (large) await setImmediate();
  options.signal.throwIfAborted();
  if (cloud && !range && !partial && !args.lineNumbers && Buffer.byteLength(source) <= args.maxBytes) {
    return { summary: notice + text, first, total, count: total, cut: false };
  }
  const room = options.cap - notice.length;
  const cap = room - " (truncated)".length;
  const privatePath = mask(args.path) !== args.path;
  const hint = (n: number) => {
    if (privatePath) return ask;
    const call = n === 0
      ? { tool: "os.fs.read_document", args: { path: args.path, format: "plain",
          ...(Buffer.byteLength(source) > 5 * 1024 * 1024 && { maxBytes: Buffer.byteLength(source) }) } }
      : { tool: "os.fs.read", args: { path: args.path, offset: tail ? offset + n : first + n,
          ...(args.limit !== undefined && { limit: args.limit - n }),
          ...(args.lineNumbers && { lineNumbers: true }),
          ...(args.maxBytes !== 65536 && { maxBytes: args.maxBytes }) } };
    return "\n… [truncated] " + JSON.stringify(call);
  };
  function after(n: number) {
    const end = first + n - 1;
    if (end === total && (!partial || tail)) return "";
    if (n === args.limit) return registered ? "\n[File continues.]" : "";
    if (end === total) return "\n… [truncated] " + scanLimit;
    if (!n && partial) return "\n… [truncated] Line too long. " + scanLimit;
    return hint(n);
  }

  // Walk the original and masked text together. maxBytes counts source
  // bytes from the selected line, never bytes spent locating that line.
  let raw = 0;
  let at = 0;
  for (let i = 1; i < first; i++) {
    raw = source.indexOf("\n", raw) + 1;
    at = text.indexOf("\n", at) + 1;
  }
  const start = at;
  let bytes = 0;
  let body = "";
  let count = 0;
  const limit = Math.min(total - first + 1, args.limit ?? Infinity);
  while (count < limit && bytes < args.maxBytes) {
    const rawEnd = source.indexOf("\n", raw);
    const end = text.indexOf("\n", at);
    const line = text.slice(at, end < 0 ? text.length : end);
    const content = line.endsWith("\r") && end >= 0 ? line.slice(0, -1) : line;
    const width = Buffer.byteLength(source.slice(raw, rawEnd < 0 ? source.length : rawEnd + 1));
    const separator = rawEnd < 0 ? 0 : source[rawEnd - 1] === "\r" ? 2 : 1;
    if (bytes + width - separator > args.maxBytes) break;
    const number = args.lineNumbers && !tail ? String(first + count).padStart(6) + "|" : "";
    if (body.length + (count ? 1 : 0) + number.length + content.length > room) break;
    body += (count ? "\n" : "") + number + content;
    count++;
    bytes += width;
    raw = rawEnd + 1;
    at = end + 1;
  }
  // Preserve the cloud byte-mode numbering of the final separator.
  if (cloud && !range && args.lineNumbers && count === total && !partial && text.endsWith("\n")) {
    body += "\n" + String(total + 1).padStart(6) + "|";
  }
  let suffix = after(count);
  while (count && suffix && body.length + suffix.length > cap) {
    body = body.slice(0, Math.max(0, body.lastIndexOf("\n")));
    suffix = after(--count);
  }
  if (!count && suffix.length > cap) suffix = ask;
  if (!count && !partial && suffix !== ask) {
    const note = "\n[Line too long. Restart as plain text.]";
    const room = Math.max(0, Math.min(8000, cap - suffix.length - note.length, args.maxBytes));
    const firstBreak = text.indexOf("\n", start);
    const line = text.slice(start, firstBreak < 0 ? text.length : firstBreak);
    // A redacted line can be shorter than its source. Never let a mask
    // pull later bytes into a byte-limited preview.
    const preview = source === text ? line.slice(0, safeBoundary(line, Math.min(line.length, room))) : "";
    const bytes = Buffer.from(preview);
    let stop = Math.min(args.maxBytes, bytes.length);
    while (stop && stop < bytes.length && (bytes[stop]! & 0xc0) === 0x80) stop--;
    if (note.length + suffix.length <= cap) body = bytes.toString("utf8", 0, stop) + note;
  }
  return { summary: notice + body + suffix, first, total, count, cut: !!suffix && count !== args.limit };
}
