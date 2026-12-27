import type { Stats } from "node:fs";
import { open } from "node:fs/promises";
import { hashReadContent } from "./fs-read-coverage.js";

// One snapshot, even for an unbounded maxBytes, a growing log or a file
// consisting entirely of newlines. Never allocate an array of all lines.
export const SCAN_BYTES = 16 * 1024 * 1024;

export async function scanFile(path: string, info: Stats, tail: boolean, signal: AbortSignal) {
  const size = info.size;
  const length = Math.min(size, SCAN_BYTES);
  const position = tail ? size - length : 0;
  const file = await open(path, "r");
  try {
    const check = async () => {
      signal.throwIfAborted();
      const now = await file.stat();
      if (!now.isFile() || now.size !== size || now.dev !== info.dev || now.ino !== info.ino ||
          now.mtimeMs !== info.mtimeMs || now.ctimeMs !== info.ctimeMs) {
        throw new Error("File changed during reading. Restart without offset.");
      }
    };
    await check();
    const data = Buffer.alloc(length);
    for (let at = 0; at < length;) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(data, at, Math.min(256 * 1024, length - at), position + at);
      if (!bytesRead) throw new Error("File changed during reading. Restart without offset.");
      at += bytesRead;
    }
    await check();
    const version = { size, position, hashedBytes: length, contentHash: hashReadContent(data) };
    // A clipped edge may contain a partial UTF-8 character or credential.
    // Keep only whole source lines on the scanned side of that boundary.
    const first = position ? data.indexOf(10) + 1 : 0;
    const end = position && !first ? 0 : position + length < size ? data.lastIndexOf(10) + 1 : length;
    return { version, source: data.toString("utf8", first, end), partial: length < size };
  } finally {
    await file.close();
  }
}

export function lineCount(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n + (text && !text.endsWith("\n") ? 1 : 0);
}

// A private key or registered multi-line secret can collapse several
// source lines into one marker. Do not assign new numbers to later code.
// Preserve common whole lines and withhold the ambiguous region.
export function maskLines(source: string, mask: (text: string) => string): string {
  const masked = mask(source);
  if (source === masked || lineCount(source) === lineCount(masked)) return masked;
  let left = 0;
  while (left < source.length && source[left] === masked[left]) left++;
  left = left ? source.lastIndexOf("\n", left - 1) + 1 : 0;
  let right = source.length;
  let suffix = right;
  for (let j = masked.length; right > left && j > left && source[right - 1] === masked[j - 1]; j--) {
    if (source[--right] === "\n") suffix = right + 1;
  }
  const middle = source.slice(left, suffix);
  const lines = lineCount(middle);
  return source.slice(0, left) + "[redacted:multiline]" +
    "\n".repeat(Math.max(0, lines - (middle.endsWith("\n") ? 0 : 1))) + source.slice(suffix);
}
