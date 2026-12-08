/** Host-created lease, carried only through the authenticated runner payload. */
import { lstatSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

export interface PrivateCacheLease { path: string; dev: string; ino: string }
export function createPrivateCache(): PrivateCacheLease {
  const path = realpathSync.native(mkdtempSync(join(tmpdir(), "atomic-agent-tool-cache-")));
  const stat = lstatSync(path, { bigint: true });
  return { path, dev: String(stat.dev), ino: String(stat.ino) };
}

/** Called only before launch or after verified whole-tree completion. Never infer ownership from env. */
export function cleanupPrivateCache(lease: PrivateCacheLease): boolean {
  try {
    const stat = lstatSync(lease.path, { bigint: true });
    if (!basename(lease.path).startsWith("atomic-agent-tool-cache-") || !stat.isDirectory() || stat.isSymbolicLink() ||
        String(stat.dev) !== lease.dev || String(stat.ino) !== lease.ino || realpathSync.native(lease.path) !== lease.path) return false;
    // Node's recursive removal unlinks symlinks/junctions within the owned tree.
    rmSync(lease.path, { recursive: true });
    return true;
  } catch { return false; }
}
