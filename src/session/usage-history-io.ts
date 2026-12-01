import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, opendirSync, readSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { renameWithRetrySync, syncDirectoryBestEffort, writeFileSyncedSync } from "../config/durable-write.js";
import { Database } from "../native/load-better-sqlite3.js";

export const USAGE_HISTORY_MAX_BYTES = 2 * 1024 * 1024;
export const USAGE_HISTORY_WRITE_DIR = "usage-history-write";

/** Fixed allocation/read ceiling, including a file growing after open. Reject links and special files. */
export function readHistoryText(path: string): string {
  if (!lstatSync(path).isFile()) throw new Error("usage history is not a regular file");
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > USAGE_HISTORY_MAX_BYTES) throw new Error("usage history exceeds its byte budget");
    const buffer = Buffer.alloc(Math.min(stat.size + 1, USAGE_HISTORY_MAX_BYTES + 1));
    let used = 0;
    while (used < buffer.length) {
      const count = readSync(fd, buffer, used, buffer.length - used, null);
      if (count === 0) break;
      used += count;
    }
    if (used > stat.size) throw new Error("usage history changed during read");
    return buffer.subarray(0, used).toString("utf8");
  } finally { closeSync(fd); }
}

/** SQLite owns the cross-process mutex across read/modify/rename. OS locks release
 * on process death; no PID guessing, age takeover or orphan lock wait. Contention
 * uses a 250ms SQLite busy timeout. Opening/validation, filesystem I/O, recovery,
 * fsync and rename retries add elapsed time; this is not a wall-clock ceiling for
 * record(). The optional report can miss a call on an I/O/lock failure. */
export function writeHistoryTransaction(path: string, update: () => string | null): boolean {
  const folder = join(dirname(path), USAGE_HISTORY_WRITE_DIR);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (!lstatSync(folder).isDirectory() || lstatSync(folder).isSymbolicLink()) return false;
  const mutexPath = join(folder, "mutex.sqlite");
  try {
    const stat = lstatSync(mutexPath);
    if (!stat.isFile() || stat.size > 64 * 1024) return false;
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const mutex = new Database(mutexPath, { timeout: 250 });
  const tmp = join(folder, `${randomUUID()}.tmp`);
  let applied = false;
  try {
    chmodSync(folder, 0o700);
    chmodSync(mutexPath, 0o600);
    return mutex.transaction(() => {
      const version = mutex.pragma("user_version", { simple: true });
      if (version !== 0 && version !== 1) return false;
      if (version === 0) mutex.pragma("user_version = 1");
      // Only a lock holder can have a temporary write. Recover an interrupted
      // holder's file, with a bounded directory scan and exact owned names.
      const directory = opendirSync(folder);
      try {
        for (let count = 0; ; count++) {
          const entry = directory.readSync();
          if (entry === null) break;
          if (count >= 64) return false;
          if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp$/.test(entry.name)) unlinkSync(join(folder, entry.name));
        }
      } finally { directory.closeSync(); }
      const text = update();
      if (text === null || Buffer.byteLength(text) > USAGE_HISTORY_MAX_BYTES) return false;
      writeFileSyncedSync(tmp, text, { mode: 0o600, flag: "wx" });
      renameWithRetrySync(tmp, path);
      applied = true;
      syncDirectoryBestEffort(dirname(path));
      return true;
    }).immediate();
  } catch (error) {
    if (applied) return true;
    throw error;
  } finally {
    try { mutex.close(); } catch { /* The JSON rename is already acknowledged. */ }
    try { unlinkSync(tmp); } catch { /* not created, or already renamed */ }
  }
}
