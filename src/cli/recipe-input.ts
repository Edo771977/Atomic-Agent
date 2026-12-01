import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { RECIPE_FILE_MAX_BYTES } from "../recipes/recipe-format.js";

const tooLarge = () => new Error(`larger than ${RECIPE_FILE_MAX_BYTES / 1024} KiB`);
const STDIN_TIMEOUT_MS = 10_000;

function decode(bytes: Buffer): string {
  const text = bytes.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(bytes)) throw new Error("Recipe input is not valid UTF-8.");
  return text;
}

/** Like run-prompt-input: nonblocking open, descriptor admission, actual byte cap. */
export function readRecipeFile(path: string): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error("Recipe input must be a regular file; use - for stdin.");
    if (stat.size > RECIPE_FILE_MAX_BYTES) throw tooLarge();
    const buffer = Buffer.allocUnsafe(RECIPE_FILE_MAX_BYTES + 1);
    let bytes = 0;
    while (bytes <= RECIPE_FILE_MAX_BYTES) {
      const count = readSync(fd, buffer, bytes, buffer.length - bytes, null);
      if (count === 0) break;
      bytes += count;
      if (bytes > RECIPE_FILE_MAX_BYTES) throw tooLarge();
    }
    return decode(buffer.subarray(0, bytes));
  } finally { closeSync(fd); }
}

/** A stalled stream cannot retain the command indefinitely, including a host test reader. */
export async function readRecipeStdin(reader?: (signal: AbortSignal) => Promise<string>): Promise<string> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Recipe stdin read timed out after 10 seconds.");
      controller.abort(error);
      reject(error);
    }, STDIN_TIMEOUT_MS);
  });
  try { return await Promise.race([(reader ?? readStdinCapped)(controller.signal), deadline]); }
  finally { clearTimeout(timer!); controller.abort(); }
}

function readStdinCapped(signal: AbortSignal): Promise<string> {
  const input = process.stdin;
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let done = false;
    const finish = (error?: unknown, text?: string) => {
      if (done) return;
      done = true;
      input.pause();
      input.off("data", onData); input.off("end", onEnd); input.off("error", onError);
      signal.removeEventListener("abort", onAbort);
      if (error !== undefined) reject(error); else resolve(text ?? "");
    };
    const onData = (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > RECIPE_FILE_MAX_BYTES) { finish(tooLarge()); return; }
      chunks.push(buffer);
    };
    const onEnd = () => {
      try { finish(undefined, decode(Buffer.concat(chunks, bytes))); }
      catch (error) { finish(error); }
    };
    const onError = (error: Error) => finish(error);
    const onAbort = () => finish(signal.reason ?? new Error("Recipe stdin read cancelled."));
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) { onAbort(); return; }
    if (input.readableEnded) { onEnd(); return; }
    if (input.destroyed) { finish(new Error("Recipe stdin is unavailable.")); return; }
    input.on("data", onData); input.once("end", onEnd); input.once("error", onError);
    input.resume();
  });
}
