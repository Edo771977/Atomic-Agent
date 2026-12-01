import { relative } from "node:path";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";

export class AttachmentWithheld extends Error {
  constructor() { super("Session policy withheld the attachment"); }
}

/** Channel uploads use the canonical path admitted at reply dispatch. Hold one regular-file descriptor through the bounded read. */
export async function readReplyAttachment(path: string, limit: number): Promise<Buffer<ArrayBuffer>> {
  const changed = () => new Error("Attachment changed after read admission");
  // Check before opening special files and again on the opened descriptor (including its parents).
  if (relative(path, await realpath(path)) !== "") throw changed();
  const before = await lstat(path, { bigint: true });
  if (!before.isFile()) throw changed();
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile() || info.dev !== before.dev || info.ino !== before.ino || relative(path, await realpath(path)) !== "") throw changed();
    if (info.size > BigInt(limit)) throw new Error("Attachment exceeds the channel upload limit");
    const bytes = Buffer.alloc(Number(info.size));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw changed();
      offset += bytesRead;
    }
    const after = await handle.stat({ bigint: true });
    const named = await lstat(path, { bigint: true });
    if (after.size !== info.size || after.mtimeNs !== info.mtimeNs || after.ctimeNs !== info.ctimeNs ||
        named.dev !== info.dev || named.ino !== info.ino || relative(path, await realpath(path)) !== "") throw changed();
    return bytes;
  } finally { await handle.close(); }
}
