import type { BigIntStats } from "node:fs";
import { lstat, open, realpath, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

type Identity = Pick<BigIntStats, "dev" | "ino" | "birthtimeNs">;
export interface CanvasDestination {
  path: string;
  logicalParent: string;
  parent: string;
  identity: Identity;
}
export interface CanvasWriteReceipt {
  /** Synchronous handoff, only after the caller's final abort/result checks. */
  release(): void;
  discard(): Promise<void>;
}
const same = (a: Identity, b: Identity): boolean =>
  a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;

function identity(stat: BigIntStats): Identity {
  if (stat.ino === 0n) throw new Error("cannot verify canvas filesystem identity");
  return { dev: stat.dev, ino: stat.ino, birthtimeNs: stat.birthtimeNs };
}

/** Capture the actual parent before presenting the filesystem approval. */
export async function prepareCanvasDestination(path: string, signal: AbortSignal): Promise<CanvasDestination> {
  signal.throwIfAborted();
  const logicalParent = dirname(path);
  const parent = await realpath(logicalParent);
  const stat = await lstat(parent, { bigint: true });
  signal.throwIfAborted();
  if (!stat.isDirectory()) throw new Error("canvas parent is not a directory");
  return { path: join(parent, basename(path)), logicalParent, parent, identity: identity(stat) };
}

async function checkParent(target: CanvasDestination): Promise<void> {
  if (await realpath(target.logicalParent) !== target.parent) throw new Error("canvas parent changed after approval");
  const current = await lstat(target.parent, { bigint: true });
  if (!current.isDirectory() || !same(current, target.identity)) throw new Error("canvas parent changed after approval");
}

/**
 * Exclusive new file, never replacement. The path is not returned to a host
 * until contents, identity and cancellation are checked. Node path operations
 * are not filesystem isolation against an arbitrary concurrent OS writer.
 */
export async function writeCanvasPage(
  target: CanvasDestination, data: Buffer, signal: AbortSignal,
): Promise<CanvasWriteReceipt> {
  let file: Awaited<ReturnType<typeof open>> | undefined;
  let created: Identity | undefined;
  let owned = true;
  let changedContents = false;
  const discard = async (): Promise<void> => {
    if (!owned) return;
    owned = false;
    if (!created || changedContents) return;
    try {
      await checkParent(target);
      const current = await lstat(target.path, { bigint: true });
      if (current.isFile() && same(current, created)) await unlink(target.path);
    } catch { /* Missing, replaced or moved paths are never ours to remove. */ }
  };
  try {
    signal.throwIfAborted();
    await checkParent(target);
    signal.throwIfAborted();
    file = await open(target.path, "wx+", 0o600);
    const initial = await file.stat({ bigint: true });
    created = identity(initial);
    if (!initial.isFile()) throw new Error("canvas destination is not a regular file");
    await checkParent(target);
    signal.throwIfAborted();
    await writeFile(file, data, { signal });
    signal.throwIfAborted();
    const written = await file.stat({ bigint: true });
    if (written.size !== BigInt(data.length)) {
      changedContents = true;
      throw new Error("canvas contents changed before publication");
    }
    // Read through the owned handle, never an externally replaced path.
    const verified = Buffer.alloc(data.length);
    let offset = 0;
    while (offset < verified.length) {
      signal.throwIfAborted();
      const read = await file.read(verified, offset, verified.length - offset, offset);
      signal.throwIfAborted();
      if (read.bytesRead === 0) break;
      offset += read.bytesRead;
    }
    if (offset !== data.length || !verified.equals(data)) {
      changedContents = true;
      throw new Error("canvas contents changed before publication");
    }
    await file.close();
    file = undefined;
    await checkParent(target);
    const current = await lstat(target.path, { bigint: true });
    signal.throwIfAborted();
    if (!current.isFile() || !same(current, created)) throw new Error("canvas destination changed before publication");
    return { release: () => { owned = false; }, discard };
  } catch (error) {
    if (file) await file.close().catch(() => undefined);
    await discard();
    signal.throwIfAborted();
    throw error;
  }
}
