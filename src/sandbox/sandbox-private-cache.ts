/** Host-created lease, carried only through the authenticated runner payload. */
import { closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdtempSync, openSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

export interface PrivateCacheLease { path: string; dev: string; ino: string }
export function createPrivateCache(): PrivateCacheLease {
  const path = realpathSync.native(mkdtempSync(join(tmpdir(), "atomic-agent-tool-cache-")));
  const stat = lstatSync(path, { bigint: true });
  const lease = { path, dev: String(stat.dev), ino: String(stat.ino) };
  try {
    writeFileSync(join(path, ".lease.json"), JSON.stringify({ version: 1, ...lease, uid: Number(stat.uid), pid: process.pid, createdAt: Date.now() }), { flag: "wx", mode: 0o600 });
  } catch (error) { cleanupPrivateCache(lease); throw error; }
  return lease;
}

/** Called only before launch or after verified whole-tree completion. Never infer ownership from env. */
export function cleanupPrivateCache(lease: PrivateCacheLease): boolean {
  try {
    const matchesLease = (): boolean => {
      const current = lstatSync(lease.path, { bigint: true });
      return current.isDirectory() && !current.isSymbolicLink() && String(current.dev) === lease.dev && String(current.ino) === lease.ino && realpathSync.native(lease.path) === lease.path;
    };
    const stat = lstatSync(lease.path, { bigint: true });
    if (!basename(lease.path).startsWith("atomic-agent-tool-cache-") || !stat.isDirectory() || stat.isSymbolicLink() ||
        String(stat.dev) !== lease.dev || String(stat.ino) !== lease.ino || realpathSync.native(lease.path) !== lease.path) return false;
    // Go module directories are commonly 0555. Only directories need owner
    // write permission to unlink their entries; never chmod files/hard links.
    const writableDirectories = (path: string): void => {
      const before = lstatSync(path, { bigint: true });
      if (before.isSymbolicLink() || !before.isDirectory()) return;
      const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try {
        const pinned = fstatSync(fd, { bigint: true });
        if (!matchesLease() || realpathSync.native(path) !== path || pinned.dev !== before.dev || pinned.ino !== before.ino) throw new Error("Cache directory changed");
        fchmodSync(fd, Number(pinned.mode & 0o777n) | 0o700);
        for (const entry of readdirSync(path)) writableDirectories(join(path, entry));
      } finally { closeSync(fd); }
    };
    if (process.platform !== "win32") writableDirectories(lease.path);
    if (!matchesLease()) return false;
    // Node's recursive removal unlinks symlinks/junctions within the owned tree.
    rmSync(lease.path, { recursive: true });
    return true;
  } catch { return false; }
}
