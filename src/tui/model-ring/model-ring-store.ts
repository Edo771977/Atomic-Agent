import { withFileLock } from "../../session/project-lock.js";
import { constants, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { writeOwnerOnlyFileAtomicSync } from "../../config/owner-only-file.js";
import {
  cleanModelRing, MODEL_RING_MAX, parseModelRingEntry,
  formatModelRingEntry,
  type ModelRingEntry,
  type ModelRingState,
} from "./model-ring.js";

/**
 * The favourite-model ring (ATO-2169) lives in the state dir, not the
 * config: a display shortlist the agent never reads, so it carries no
 * schema version and a missing or broken file is simply an empty ring.
 * Same shape of file as model-spotlight-seen.json.
 *
 * ATO-2500: one list for both apps. The desktop runs on the same state
 * dir (`~/.atomic-agent`) and its model picker's Favorites group reads
 * and writes this file through its main process
 * (desktop/main/model-favorites-store.ts), in this format: `{"models":
 * ["provider/model", ...]}`, oldest first, at most MODEL_RING_MAX. Each
 * side reads the file again before it changes it, so a star set in one
 * app is not lost to a write from the other.
 */
export const MODEL_RING_FILE = "model-favorites.json";

const MAX_BYTES = 16 * 1024;

function checkedPath(stateDir: string): string {
  if (relative(stateDir, realpathSync.native(stateDir))) throw new Error("Unverified state folder");
  return join(stateDir, MODEL_RING_FILE);
}

export function readModelRing(stateDir: string): ModelRingEntry[] {
  try {
    const path = checkedPath(stateDir);
    const before = lstatSync(path,{bigint:true});
    if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(MAX_BYTES)) return [];
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const file = fstatSync(fd,{bigint:true});
      if (!file.isFile() || file.nlink !== 1n || file.ino !== before.ino || file.dev !== before.dev || file.size !== before.size) return [];
      const data = Buffer.alloc(Number(file.size));
      let offset = 0;
      while (offset < data.length) {
        const n = readSync(fd,data,offset,data.length-offset,offset);
        if (!n) return [];
        offset += n;
      }
      const after = fstatSync(fd,{bigint:true});
      const named = lstatSync(path,{bigint:true});
      if (after.ctimeNs !== file.ctimeNs || named.ino !== file.ino || named.dev !== file.dev || relative(path,realpathSync.native(path))) return [];
      return cleanModelRing(JSON.parse(data.toString("utf8"))?.models);
    } finally { closeSync(fd); }
  } catch { return []; }
}

export function writeModelRing(stateDir: string, ring: readonly ModelRingEntry[], expected?: readonly ModelRingEntry[]): boolean {
  if (ring.length > MODEL_RING_MAX || ring.some(e => !parseModelRingEntry(formatModelRingEntry(e)))) return false;
  try {
    mkdirSync(stateDir,{recursive:true});
    const path = checkedPath(stateDir);
    const lock = path + ".lock";
    const lockInfo = lstatSync(lock,{throwIfNoEntry:false});
    if (lockInfo && (!lockInfo.isFile() || lockInfo.nlink !== 1 || lockInfo.size > 4096)) return false;
    const updated = withFileLock(lock, () => {
      const existing = lstatSync(path,{throwIfNoEntry:false});
      if (existing && (!existing.isFile() || existing.nlink !== 1 || existing.size > MAX_BYTES)) return false;
      if (expected && JSON.stringify(readModelRing(stateDir)) !== JSON.stringify(expected)) return false;
      writeOwnerOnlyFileAtomicSync(path, JSON.stringify({models:ring.map(formatModelRingEntry)}) + "\n");
      return true;
    }, {waitMs:0});
    return updated.ok && updated.value;
  } catch { return false; }
}

/**
 * The ring the TUI starts with (ATO-2500): the `--models` list for this
 * session when one was given, else the shared file.
 */
export function startupModelRing(sessionRing: readonly ModelRingEntry[] | null, stateDir: string): ModelRingState {
  return sessionRing
    ? { entries: [...sessionRing], sessionOnly: true }
    : { entries: readModelRing(stateDir), sessionOnly: false };
}
