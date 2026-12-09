import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanupPrivateCache } from "./sandbox-private-cache.js";
import { readPrivateCacheUsage, type PrivateCacheUsage } from "./sandbox-cache-users.js";

export const PRIVATE_CACHE_MIN_AGE = 24 * 60 * 60 * 1000;
/** Host-only test seams, never a tool argument or environment grant. */
export interface CacheSweepHost { uid?: () => number | undefined; now?: () => number; usage?: () => PrivateCacheUsage }
/** Only immediate, metadata-bearing owned children of the canonical OS temp root. */
export function scavengePrivateCaches(root = tmpdir(), host: CacheSweepHost = {}): { removed: number; retained: number } {
  const result = { removed: 0, retained: 0 };
  try {
    const uid = host.uid ? host.uid() : process.getuid?.(); if (uid === undefined) return result;
    const now = host.now?.() ?? Date.now(), canonicalRoot = realpathSync.native(root);
    if (!Number.isFinite(now)) return result;
    const names = readdirSync(canonicalRoot).filter(name => /^atomic-agent-tool-cache-[a-zA-Z0-9-]{6,80}$/.test(name));
    if (!names.length) return result;
    if (names.length > 2000) return { removed: 0, retained: names.length };
    // Take one complete census. No available negative view means no removal.
    let usage: PrivateCacheUsage;
    try { usage = host.usage ? host.usage() : readPrivateCacheUsage(uid); }
    catch { return { removed: 0, retained: names.length }; }
    for (const name of names) {
      let removed = false;
      try {
        const path = join(canonicalRoot, name), stat = lstatSync(path, { bigint: true });
        if (dirname(path) !== canonicalRoot || !stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== BigInt(uid) || realpathSync.native(path) !== path) throw Error("Not an owned lease");
        const marker = join(path, ".lease.json"), before = lstatSync(marker, { bigint: true });
        if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.uid !== BigInt(uid) || before.size > 2048n) throw Error("Not lease metadata");
        const fd = openSync(marker, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        let value: Record<string, unknown>;
        try {
          const opened = fstatSync(fd, { bigint: true });
          if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size) throw Error("Metadata changed");
          const bytes = Buffer.alloc(Number(opened.size) + 1), used = readSync(fd, bytes, 0, bytes.length, 0);
          const after = fstatSync(fd, { bigint: true });
          if (used !== Number(opened.size) || after.ctimeNs !== opened.ctimeNs || after.mtimeNs !== opened.mtimeNs) throw Error("Metadata changed");
          value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used))) as Record<string, unknown>;
        } finally { closeSync(fd); }
        if (!value || Object.keys(value).sort().join() !== "createdAt,dev,ino,path,pid,uid,version" || value.version !== 1 || value.path !== path || value.dev !== String(stat.dev) || value.ino !== String(stat.ino) ||
            value.uid !== uid || !Number.isSafeInteger(value.pid) || (value.pid as number) < 1 || typeof value.createdAt !== "number" || !Number.isFinite(value.createdAt) || value.createdAt < 0 ||
            Math.max(value.createdAt, Number(stat.birthtimeMs), Number(stat.mtimeMs)) > now - PRIVATE_CACHE_MIN_AGE) throw Error("Lease is recent or unverified");
        if (usage.pids.has(value.pid as number) || usage.references.some(reference => reference.includes(path))) throw Error("Lease is in use");
        // cleanupPrivateCache rechecks lstat/dev/ino/realpath and never chmods files.
        removed = cleanupPrivateCache({ path, dev: value.dev as string, ino: value.ino as string });
      } catch { /* Missing, changed, foreign or indeterminate leases remain on disk. */ }
      if (removed) result.removed++; else result.retained++;
    }
  } catch { /* Startup remains available; failed enumeration authorizes no cleanup. */ }
  return result;
}
