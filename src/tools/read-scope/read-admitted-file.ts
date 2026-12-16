import { relative } from "node:path";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";

/** Read only the admitted canonical regular file, through one descriptor and within the caller’s byte limit. */
export async function readAdmittedFile(path: string, limit: number, signal?: AbortSignal, requireSingleLink = false,
  expected?: { dev: bigint; ino: bigint }): Promise<Buffer<ArrayBuffer>> {
  signal?.throwIfAborted();
  const changed = () => new Error("File changed after read admission");
  // Check before opening special files and again on the opened descriptor (including its parents).
  if (relative(path, await realpath(path)) !== "") throw changed();
  const before = await lstat(path, { bigint: true });
  if (!before.isFile() || expected && (before.dev !== expected.dev || before.ino !== expected.ino)) throw changed();
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile() || (requireSingleLink && info.nlink !== 1n) || info.dev !== before.dev || info.ino !== before.ino || relative(path, await realpath(path)) !== "") throw changed();
    if (info.size > BigInt(limit)) throw new Error("File exceeds the read limit");
    const bytes = Buffer.alloc(Number(info.size));
    let offset = 0;
    while (offset < bytes.length) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(bytes, offset, Math.min(bytes.length - offset, 256 * 1024), offset);
      if (!bytesRead) throw changed();
      offset += bytesRead;
    }
    const after = await handle.stat({ bigint: true });
    const named = await lstat(path, { bigint: true });
    if ((requireSingleLink && after.nlink !== 1n) || after.size !== info.size || after.mtimeNs !== info.mtimeNs || after.ctimeNs !== info.ctimeNs ||
        named.dev !== info.dev || named.ino !== info.ino || relative(path, await realpath(path)) !== "") throw changed();
    signal?.throwIfAborted();
    return bytes;
  } finally { await handle.close(); }
}
