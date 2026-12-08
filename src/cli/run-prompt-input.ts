import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";

export const MAX_RUN_PROMPT_BYTES = 4 * 1024 * 1024;
const tooLarge = (): Error => new Error("prompt exceeds the 4 MiB (4194304 bytes) limit");

/** Open nonblocking before fstat so a FIFO cannot stall admission. */
export function readRunPromptFile(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error("prompt input must be a regular file; use - for stdin");
    if (stat.size > MAX_RUN_PROMPT_BYTES) throw tooLarge();
    const buffer = Buffer.allocUnsafe(64 * 1024);
    const chunks: Buffer[] = [];
    let bytes = 0;
    while (true) {
      const count = readSync(fd, buffer, 0, Math.min(buffer.length, MAX_RUN_PROMPT_BYTES - bytes + 1), null);
      if (count === 0) break;
      bytes += count;
      if (bytes > MAX_RUN_PROMPT_BYTES) throw tooLarge();
      chunks.push(Buffer.from(buffer.subarray(0, count)));
    }
    return Buffer.concat(chunks, bytes).toString("utf8");
  } finally { closeSync(fd); }
}

async function readStdinBytes(input: AsyncIterable<string | Uint8Array>, limit: number, oversized: () => Error): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of input) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > limit) throw oversized();
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, bytes);
}

export async function readRunPromptStdin(input: AsyncIterable<string | Uint8Array>): Promise<string> {
  return (await readStdinBytes(input, MAX_RUN_PROMPT_BYTES, tooLarge)).toString("utf8");
}

/** Context is explicit, bounded and text-only; it never shares approval input. */
export async function readRunStdinContext(input: AsyncIterable<string | Uint8Array>): Promise<string> {
  const bytes = await readStdinBytes(input, 64 * 1024, () => new Error("stdin context exceeds the 64 KiB (65536 bytes) limit"));
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error("stdin context must be valid UTF-8 text, not binary input"); }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffd]/u.test(text)) throw new Error("stdin context contains NUL, binary or control characters");
  return text;
}
