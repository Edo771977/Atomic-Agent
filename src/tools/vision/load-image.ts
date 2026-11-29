import { constants, type BigIntStats } from "node:fs";
import { lstat, open, realpath, stat, type FileHandle } from "node:fs/promises";
import { extname } from "node:path";
import type { StructuredLogger } from "../../tracing/structured-logger.js";
import { resolveUserPath } from "../os/expand-home.js";
import { sniffImageType } from "./sniff-image-type.js";
import type { VisionReadFile } from "./read-paths.js";

const MIME_BY_EXT: ReadonlyMap<string, string> = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
]);

/** How the returned `mimeType` was decided — surfaced for trace logs. */
export type MimeTypeSource = "bytes" | "extension";

export interface LoadedImage {
  /** Absolute path the bytes came from, for trace logs. */
  path: string;
  /** Raw image bytes — not base64 encoded. */
  bytes: Uint8Array;
  /** MIME type: sniffed from the bytes, else derived from the extension. */
  mimeType: string;
  /** Which of the two decided `mimeType`. */
  mimeTypeSource: MimeTypeSource;
}

export interface LoadImageOptions {
  /** Fresh registry stamp; null means no file could be sealed at dispatch. */
  admittedFile?: VisionReadFile | null;
  /**
   * Optional — used only to warn when the extension contradicts the
   * bytes. The load succeeds either way; this is a breadcrumb for the
   * operator, not a control flow.
   */
  logger?: StructuredLogger | undefined;
  /**
   * Refuse — **before reading** — a file whose on-disk size already
   * exceeds the caller's per-image cap (`config.vision.maxImageBytes`).
   * Deciding the format from the bytes means the read now happens for
   * every path the agent names, including ones the extension used to
   * reject unopened, so the cheap `stat` is what keeps
   * `vision.describe /var/log/install.log` from materialising a
   * multi-gigabyte buffer only to throw it away. Absent disables the
   * guard, for callers with no cap of their own.
   */
  maxBytes?: number | undefined;
}

export class ImageFileNotFoundError extends Error {
  constructor(readonly path: string) {
    super(`image file not found: ${path}`);
    this.name = "ImageFileNotFoundError";
  }
}

export class UnsupportedImageFormatError extends Error {
  constructor(path: string, ext: string) {
    super(
      `unsupported image ${path}: the bytes match no supported image format` +
        ` and the extension "${ext}" is not one of ${Array.from(
          MIME_BY_EXT.keys(),
        ).join(", ")} — accepted formats: ${Array.from(
          new Set(MIME_BY_EXT.values()),
        ).join(", ")}`,
    );
    this.name = "UnsupportedImageFormatError";
  }
}

/**
 * The file is already bigger than the caller's per-image cap, so there
 * is no point reading it. Raised from the `stat` that precedes the read
 * — the byte-length check the caller keeps afterwards still covers a
 * file that grows between the two.
 */
export class ImageTooLargeError extends Error {
  constructor(path: string, size: number, maxBytes: number, measurement: "disk" | "read" = "disk") {
    super(
      `image ${path} exceeds maxImageBytes=${maxBytes} (${size} bytes ${measurement === "read" ? "read" : "on disk"})`,
    );
    this.name = "ImageTooLargeError";
  }
}

/**
 * Not a regular file. `readFile` on a character device (`/dev/zero`,
 * `/dev/urandom`) or a FIFO never returns — it grows a buffer until the
 * process dies — and typing an image from its bytes means we would
 * otherwise open whatever path the agent hands us before any check can
 * reject it.
 */
export class NotARegularFileError extends Error {
  constructor(path: string) {
    super(
      `${path} is not a regular file — vision.describe reads images from` +
        ` files on disk, not from devices, pipes or directories`,
    );
    this.name = "NotARegularFileError";
  }
}

/**
 * Read an image from disk and return its raw bytes plus the MIME type
 * to label them with. Path resolution mirrors the OS tools' contract:
 * tilde expansion + relative-to-`workingDir`. Used by `vision.describe`
 * so the agent can pass an `image_url` param pointing at a
 * session-relative file.
 *
 * **Precedence: the bytes win.** A filename is a claim made by whoever
 * uploaded the file, and for anything that arrives through a chat
 * channel that is the client, not us — `src/channels/attachments/inbox.ts`
 * stores an attachment under the platform's own (sanitised) filename and
 * never inspects the content, so a PNG screenshot sent from Telegram
 * lands on disk as `photo.jpg`. Typing it from that extension put a
 * `data:image/jpeg;base64,<PNG bytes>` URL on the wire in
 * `describeImageViaOpenAi`, and the provider rejected it with a 400 that
 * named neither the file nor the mismatch.
 *
 * When the bytes match **no** supported signature we deliberately keep
 * the old behaviour and fall back to the extension rather than
 * rejecting: the sniffer only knows four formats, `readFile` gives us no
 * guarantee the prefix is meaningful for every encoder variant in the
 * wild, and a stricter rule would break files that describe fine today.
 * The failure mode we are fixing is a *confidently wrong* label, not a
 * missing one.
 *
 * Consequence worth stating: the file is now read **before** the format
 * is decided, because only the bytes can decide it. A supported image
 * with no extension at all — common for downloads and for `mktemp`-style
 * names — used to be rejected without ever being opened and now loads.
 *
 * That is also why the read is fronted by a `stat`. The extension check
 * used to be the thing that stopped `vision.describe` from opening an
 * arbitrary path; with it gone, the two cases where `readFile` is
 * unbounded have to be rejected explicitly — anything that is not a
 * regular file (`/dev/zero` grows a buffer until the process dies) and
 * a regular file already past the caller's `maxBytes`.
 */
export async function loadImageFile(
  inputPath: string,
  workingDir: string,
  options: LoadImageOptions = {},
): Promise<LoadedImage> {
  const absolute = resolveUserPath(inputPath, workingDir);
  const ext = extname(absolute).toLowerCase();
  const fromExtension = MIME_BY_EXT.get(ext);
  let buffer: Buffer;
  try { buffer = await readPinnedImage(absolute, options); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ELOOP") throw imageChanged(absolute);
    if (code === "ENOENT" || code === "ENOTDIR") {
      // Proc/dev aliases can stat successfully although realpath cannot name
      // their pipe:[inode] target. Check metadata only; never open/read it.
      const metadata = await stat(absolute).catch(() => undefined);
      if (metadata && !metadata.isFile()) throw new NotARegularFileError(absolute);
      throw new ImageFileNotFoundError(absolute);
    }
    throw error;
  }
  const bytes = new Uint8Array(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  const fromBytes = sniffImageType(bytes);
  const mimeType = fromBytes ?? fromExtension;
  if (mimeType === undefined) {
    throw new UnsupportedImageFormatError(absolute, ext || "(none)");
  }
  if (
    fromBytes !== null &&
    fromExtension !== undefined &&
    fromBytes !== fromExtension
  ) {
    // Not an error — we just corrected it — but the next operator
    // staring at an inbox full of misnamed `.jpg` files should not have
    // to rediscover why.
    options.logger?.warn("image extension contradicts its bytes", {
      path: absolute,
      extension: ext,
      fromExtension,
      fromBytes,
    });
  }
  return {
    path: absolute,
    bytes,
    mimeType,
    mimeTypeSource: fromBytes !== null ? "bytes" : "extension",
  };
}

function imageChanged(path: string): Error {
  return new Error(`image ${path} changed after read admission; retry with the current path`);
}

function sameFile(a: Pick<BigIntStats, "dev" | "ino">, b: Pick<BigIntStats, "dev" | "ino">): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

/** Read the verified descriptor, never reopen the pathname after its check. */
async function readPinnedImage(absolute: string, options: LoadImageOptions): Promise<Buffer> {
  const changed = () => imageChanged(absolute);
  const actual = await realpath(absolute);
  if (options.admittedFile === null) throw changed();
  if (options.admittedFile && actual !== options.admittedFile.path) throw changed();
  const before = await lstat(actual, { bigint: true });
  if (!before.isFile()) throw new NotARegularFileError(absolute);
  if (options.admittedFile && !sameFile(before, options.admittedFile)) throw changed();
  const checkSize = (size: number, measurement: "disk" | "read" = "disk") => {
    if (options.maxBytes !== undefined && size > options.maxBytes) throw new ImageTooLargeError(absolute, size, options.maxBytes, measurement);
  };
  checkSize(Number(before.size));
  const file = await open(actual, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = await file.stat({ bigint: true });
    if (!opened.isFile() || !sameFile(before, opened) || (options.admittedFile && !sameFile(opened, options.admittedFile))) throw changed();
    // Also covers a swapped parent on systems without O_NOFOLLOW (Windows).
    if (await realpath(absolute) !== actual || !sameFile(opened, await lstat(actual, { bigint: true }))) throw changed();
    checkSize(Number(opened.size));
    const buffer = options.maxBytes === undefined ? await file.readFile() : await readAtMost(file, options.maxBytes + 1);
    checkSize(buffer.byteLength, "read");
    const after = await file.stat({ bigint: true });
    if (await realpath(absolute) !== actual || !sameFile(opened, await lstat(actual, { bigint: true })) ||
        !sameFile(opened, after) || opened.size !== after.size || opened.mtimeNs !== after.mtimeNs || opened.ctimeNs !== after.ctimeNs) throw changed();
    return buffer;
  } finally { await file.close(); }
}

/** Bound bytes obtained from a growing file as well as allocations per read. */
async function readAtMost(file: FileHandle, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  while (size < limit) {
    const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, limit - size));
    const { bytesRead } = await file.read({ buffer: chunk, offset: 0, length: chunk.byteLength, position: null });
    if (bytesRead === 0) break;
    chunks.push(chunk.subarray(0, bytesRead));
    size += bytesRead;
  }
  return Buffer.concat(chunks, size);
}
