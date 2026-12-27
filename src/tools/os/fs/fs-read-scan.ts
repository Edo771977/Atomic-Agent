import type { Stats } from "node:fs";
import { open, stat, type FileHandle } from "node:fs/promises";
import { hashReadContent } from "./fs-read-coverage.js";
import type { FileReadVersion } from "./fs-read-freshness.js";

export const SCAN_BYTES = 16 * 1024 * 1024;
const BLOCK = 256 * 1024;

async function readBlocks(file: FileHandle, position: number, length: number, signal: AbortSignal) {
  const data = Buffer.alloc(length);
  for (let at = 0; at < length;) {
    signal.throwIfAborted();
    const { bytesRead } = await file.read(data, at, Math.min(BLOCK, length - at), position + at);
    if (!bytesRead) return data.subarray(0, at);
    at += bytesRead;
  }
  return data;
}

function sameFile(a: Stats, b: Stats) {
  return a.dev === b.dev && a.ino === b.ino;
}

// Verify growth with one scratch block, without allocating a second
// snapshot or extending the interval to include concurrent appends.
async function matches(file: FileHandle, position: number, data: Buffer, signal: AbortSignal) {
  const block = Buffer.alloc(Math.min(BLOCK, data.length));
  for (let at = 0; at < data.length;) {
    signal.throwIfAborted();
    const { bytesRead } = await file.read(block, 0, Math.min(BLOCK, data.length - at), position + at);
    if (!bytesRead || !block.subarray(0, bytesRead).equals(data.subarray(at, at + bytesRead))) return false;
    at += bytesRead;
  }
  return true;
}

async function snapshot(path: string, initial: Stats, tail: boolean, signal: AbortSignal,
  previous?: FileReadVersion) {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error("Expected a regular file.");
    const size = initial.size;
    const length = Math.min(size, SCAN_BYTES);
    const position = tail ? size - length : 0;
    const data = await readBlocks(file, position, length, signal);
    const full = data.length === length;
    const version = {
      size: full ? size : position + data.length, position,
      hashedBytes: data.length, contentHash: hashReadContent(data),
    };

    // Compare the exact bytes seen before, even when EOF (and thus the
    // suffix window) moved. Reuse this scan whenever it covers them.
    let changed = false;
    if (previous) {
      const start = previous.position ?? 0;
      const offset = start - position;
      const count = previous.hashedBytes;
      if (previous.size > size) changed = true;
      else if (!offset && count === data.length) changed = previous.contentHash !== version.contentHash;
      else {
        const prior = offset >= 0 && offset + count <= data.length
          ? data.subarray(offset, offset + count)
          : await readBlocks(file, start, count, signal);
        changed = hashReadContent(prior) !== previous.contentHash;
      }
    }

    // A rename can leave the descriptor unchanged. Check the name too.
    // Growth alone is fine, but verify the fixed interval in case a
    // writer also rewrote earlier bytes. Never chase the new EOF.
    const now = await stat(path).catch(() => undefined);
    let stable = false;
    if (now && full && sameFile(initial, info) && sameFile(info, now)) {
      if (now.size === size) {
        stable = now.mtimeMs === initial.mtimeMs && now.ctimeMs === initial.ctimeMs;
      } else if (now.size > size && await matches(file, position, data, signal)) {
        const end = await stat(path).catch(() => undefined);
        stable = !!end && sameFile(info, end) && end.size >= now.size;
      }
    }
    return { data, version, changed, stable };
  } finally {
    await file.close();
  }
}

export async function scanFile(path: string, info: Stats, tail: boolean, signal: AbortSignal,
  previous?: FileReadVersion) {
  let last: Awaited<ReturnType<typeof snapshot>> | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    signal.throwIfAborted();
    try {
      const initial = attempt ? await stat(path) : info;
      if (!initial.isFile()) throw new Error("Expected a regular file.");
      const result = await snapshot(path, initial, tail, signal, previous);
      if (result.stable || result.data.length) last = result;
      if (result.stable) break;
    } catch (error) {
      signal.throwIfAborted();
      if (attempt === 2 && !last) throw error;
    }
  }
  signal.throwIfAborted();
  if (!last) throw new Error("File changed during reading. No text available.");
  const { data, version, changed, stable } = last;
  const { size, position } = version;
  // A clipped edge may contain a partial UTF-8 character or credential.
  const first = position ? data.indexOf(10) + 1 : 0;
  const end = position && !first ? 0 : position + data.length < size ? data.lastIndexOf(10) + 1 : data.length;
  return { version, source: data.toString("utf8", first, end), partial: data.length < size, changed, stable };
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
