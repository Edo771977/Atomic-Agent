import { lstat, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { hasOwnerOnlyWindowsDirectoryAcl, restrictWindowsDirectoryAcl } from "../config/windows-acl.js";
import { insideMediaRoot } from "../tools/os/media-text/media-text-admission.js";

const MODEL_STAGE_PREFIX = ".media-model-";
const MAX_STAGE_AGE_MS = 60 * 60 * 1000;
const samePath = (a: string, b: string) => relative(a, b) === "";
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

async function ordinaryDirectory(path: string) {
  const stat = await lstat(path);
  return stat.isDirectory() ? stat : null;
}

async function verifiedDirectory(path: string, restrict = false): Promise<boolean> {
  const before = await ordinaryDirectory(path);
  if (!before || !samePath(path, await realpath(path))) return false;
  const privateAccess = process.platform === "win32"
    ? (restrict ? restrictWindowsDirectoryAcl(path) : hasOwnerOnlyWindowsDirectoryAcl(path))
    : before.uid === process.getuid?.() && (before.mode & 0o077) === 0;
  if (!privateAccess) return false;
  const after = await ordinaryDirectory(path);
  return after !== null && after.dev === before.dev && after.ino === before.ino && samePath(path, await realpath(path));
}

/** The names and identities are checked with lstat before removing an old stage. */
export async function removeOldMediaModelStages(path: string, project: string, signal: AbortSignal, now = Date.now()): Promise<void> {
  signal.throwIfAborted();
  try {
    const original = await ordinaryDirectory(path);
    if (!original) return;
    const directory = await realpath(path);
    if (insideMediaRoot(await realpath(project), directory)) return;
    const entries = await readdir(directory);
    for (const name of entries) {
      signal.throwIfAborted();
      if (!name.startsWith(MODEL_STAGE_PREFIX) || name === MODEL_STAGE_PREFIX) continue;
      const candidate = join(directory, name);
      try {
        const first = await ordinaryDirectory(candidate);
        if (!first || now - first.mtimeMs <= MAX_STAGE_AGE_MS) continue;
        const parent = await ordinaryDirectory(path);
        if (!parent || parent.dev !== original.dev || parent.ino !== original.ino || !samePath(directory, await realpath(path))) return;
        const fresh = await ordinaryDirectory(candidate);
        if (!fresh || fresh.dev !== first.dev || fresh.ino !== first.ino || fresh.mtimeMs !== first.mtimeMs) continue;
        signal.throwIfAborted();
        await rm(candidate, { recursive: true, force: true });
      } catch (error) {
        if (!missing(error)) throw error;
      }
    }
  } catch (error) {
    if (!missing(error)) throw error;
  }
}

/** Resolve through existing ancestors before any mkdir. */
async function prospectiveDirectory(path: string): Promise<string> {
  try { return await realpath(path); }
  catch (error) {
    const parent = dirname(path);
    if (!missing(error) || parent === path) throw error;
    return join(await prospectiveDirectory(parent), basename(path));
  }
}

export function mediaTextDirectories(stateDir: string, modelDir: string, project: string, signal: AbortSignal) {
  let scratch: string | undefined;
  let modelParent: string | undefined;
  return {
    async stateIsInsideProject() {
      signal.throwIfAborted();
      const [workingDir, state] = await Promise.all([realpath(project), realpath(stateDir)]);
      signal.throwIfAborted();
      return insideMediaRoot(workingDir, state);
    },
    async prepare() {
      signal.throwIfAborted();
      const state = await realpath(stateDir);
      if (insideMediaRoot(await realpath(project), state)) throw Error("Media state directory is inside the project.");
      signal.throwIfAborted();
      scratch = await mkdtemp(join(state, "media-text-"));
      if (!await verifiedDirectory(scratch, true)) throw Error("Media state privacy could not be verified.");
      return scratch;
    },
    async prepareDownload() {
      signal.throwIfAborted();
      const target = await prospectiveDirectory(modelDir);
      if (insideMediaRoot(await realpath(project), target)) throw Error("Media model directory is inside the project.");
      signal.throwIfAborted();
      await mkdir(target, { recursive: true, mode: 0o700 });
      if (!await ordinaryDirectory(modelDir) || !samePath(target, await realpath(modelDir))) {
        throw Error("Media model directory identity could not be verified.");
      }
      modelParent = target;
    },
    async verify(path: string) {
      signal.throwIfAborted();
      if (scratch) {
        if (samePath(scratch, path)) return verifiedDirectory(path);
        if (samePath(scratch, dirname(path)) && basename(path).startsWith("media-request-")) {
          // A new child can default to Administrators under an elevated Windows token.
          return verifiedDirectory(path, true);
        }
      }
      if (modelParent && samePath(modelParent, dirname(path)) && basename(path).startsWith(MODEL_STAGE_PREFIX)) {
        return verifiedDirectory(path, true);
      }
      return false;
    },
    async clean() {
      if (scratch) await rm(scratch, { recursive: true, force: true });
    },
  };
}
