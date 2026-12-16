import { constants, type BigIntStats } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import type { ReadTargetCheck } from "../../read-scope/confine-reads.js";
import type { ToolContext } from "../../tool-registry.js";

export const MEDIA_AUDIO_BYTES = 25 * 1024 * 1024;
export class MediaFileTooLargeError extends Error {}
const refused = (): never => { throw new Error("Media file admission unavailable"); };
export const insideMediaRoot = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
};
const equalPath = (a: string, b: string): boolean => relative(a, b) === "";
const sameId = (a: BigIntStats, b: BigIntStats): boolean => a.dev === b.dev && a.ino === b.ino;
const sameFile = (a: BigIntStats, b: BigIntStats): boolean => sameId(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
type Context = Pick<ToolContext, "sessionId" | "workingDir" | "signal" | "stepIndex">;
export interface MediaAdmissionDependencies {
  checkRead: ReadTargetCheck;
  readRoots: (ctx: Context) => readonly string[];
  protectedInputs: (ctx: Context) => readonly string[];
}
type Pin = { path: string; info: BigIntStats };
export interface MediaAdmission { name: string; real: string; info: BigIntStats; pins: Pin[]; maxBytes: number }

/** Resolve missing protected paths through an existing ancestor; never invent a canonical root. */
async function protectedReal(path: string): Promise<string> {
  if (!isAbsolute(path)) return refused();
  const missing: string[] = []; let parent = path;
  for (;;) {
    try { return join(await realpath(parent), ...missing); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const next = dirname(parent); if (next === parent) throw error;
      missing.unshift(basename(parent)); parent = next;
    }
  }
}

async function parents(path: string): Promise<Pin[]> {
  const pins: Pin[] = [];
  for (let parent = dirname(path);;) {
    const info = await lstat(parent, { bigint: true });
    // Pin directory identity, including link identity; unrelated directory mtime
    // changes are allowed. The final realpath is checked independently.
    if (!info.isDirectory() && !info.isSymbolicLink()) return refused();
    pins.push({ path: parent, info }); const next = dirname(parent); if (next === parent) break; parent = next;
  }
  return pins;
}

/** Both spelling and canonical target must be scoped. No general file index. */
async function inspectMediaFile(name: string, ctx: Context, deps: MediaAdmissionDependencies, previous?: MediaAdmission, maxBytes = MEDIA_AUDIO_BYTES): Promise<MediaAdmission> {
  ctx.signal.throwIfAborted();
  const roots = deps.readRoots(ctx); if (!roots.length || !roots.every(isAbsolute)) return refused();
  if (!roots.some(root => insideMediaRoot(root, name))) return refused();
  const real = await realpath(name);
  const canonicalRoots = await Promise.all(roots.map(root => realpath(root)));
  if (!canonicalRoots.some(root => insideMediaRoot(root, real))) return refused();
  const namedInfo = await lstat(name, { bigint: true });
  const info = await lstat(real, { bigint: true });
  if ((!namedInfo.isFile() && !namedInfo.isSymbolicLink()) || !info.isFile() || info.ino === 0n || info.nlink !== 1n || info.size < 0n) return refused();
  // Exact protected files include inode aliases; directories are never scanned.
  for (const input of deps.protectedInputs(ctx)) {
    const canonical = await protectedReal(input);
    if ([input, canonical].some(path => insideMediaRoot(path, name) || insideMediaRoot(path, real))) return refused();
    try { const protectedInfo = await lstat(canonical, { bigint: true }); if (protectedInfo.isFile() && sameId(protectedInfo, info)) return refused(); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  if (info.size > BigInt(maxBytes)) throw new MediaFileTooLargeError();
  const pins = [...await parents(name), ...await parents(real), { path: name, info: namedInfo }];
  if (previous) {
    if (!equalPath(real, previous.real) || !sameFile(info, previous.info)) return refused();
    for (const pin of previous.pins) {
      const current = await lstat(pin.path, { bigint: true });
      if (!sameId(pin.info, current) || pin.info.isSymbolicLink() !== current.isSymbolicLink() ||
          (!pin.info.isDirectory() && !sameFile(pin.info, current))) return refused();
    }
  }
  if (!equalPath(real, await realpath(name))) return refused();
  ctx.signal.throwIfAborted(); return { name, real, info, pins, maxBytes };
}

/** Refuse protected/changed files before a read guard can ask a futile question.
 * Every guard await is followed by the same live inspection, without another prompt. */
export async function admitMediaFile(name: string, ctx: Context, deps: MediaAdmissionDependencies, previous?: MediaAdmission, maxBytes = MEDIA_AUDIO_BYTES): Promise<MediaAdmission> {
  maxBytes = previous?.maxBytes ?? maxBytes;
  let admitted = await inspectMediaFile(name, ctx, deps, previous, maxBytes);
  for (const path of [name, admitted.real]) {
    if (await deps.checkRead("os.fs.read", { path }, ctx) !== null) return refused();
    admitted = await inspectMediaFile(name, ctx, deps, admitted, maxBytes);
  }
  return admitted;
}

/** Open only after consent, then read the admitted identity from this descriptor. */
export async function readMediaDescriptor(pin: MediaAdmission, ctx: Context, deps: MediaAdmissionDependencies): Promise<Buffer> {
  await admitMediaFile(pin.name, ctx, deps, pin);
  const handle = await open(pin.real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || !sameFile(pin.info, before)) return refused();
    await admitMediaFile(pin.name, ctx, deps, pin);
    const bytes = Buffer.alloc(Number(before.size)); let offset = 0;
    while (offset < bytes.length) {
      ctx.signal.throwIfAborted();
      const { bytesRead } = await handle.read(bytes, offset, Math.min(256 * 1024, bytes.length - offset), offset);
      if (!bytesRead) return refused(); offset += bytesRead;
    }
    if (!sameFile(before, await handle.stat({ bigint: true }))) return refused();
    await admitMediaFile(pin.name, ctx, deps, pin);
    ctx.signal.throwIfAborted(); return bytes;
  } finally { await handle.close(); }
}

// ZWNJ is ordinary spelling. Extended_Pictographic includes space reserved
// for future emoji. Check each join independently, including family chains.
export function deceptiveMediaName(value: string): boolean {
  return /[\p{Cc}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/u.test(value) ||
    /(?<!\p{Extended_Pictographic}\ufe0f?\p{Emoji_Modifier}?)\u200d|\u200d(?![\p{Extended_Pictographic}\p{Emoji_Modifier}])/u.test(value);
}

export async function inspectTessdata(value: string, ctx: Context, deps: MediaAdmissionDependencies, state: string, requested?: string):
Promise<{ directory?: string; warning?: string }> {
  const ignore = (why: string) => ({ warning: "TESSDATA_PREFIX ignorata: " + why + "." });
  const local = (path: string) => isAbsolute(path) && !/^[\\/]{2}|\p{Cc}/u.test(path) &&
    (process.platform !== "win32" || /^[a-z]:[\\/]/i.test(path));
  if (!local(value)) return ignore("serve un percorso locale assoluto senza controlli");
  let directory: string;
  const protectedPaths: string[] = [];
  try {
    directory = await realpath(value);
    if (!local(directory)) return ignore("destinazione non locale o con controlli");
    if (!(await lstat(directory)).isDirectory()) return ignore("la destinazione non è una cartella");
    const home = homedir();
    const canonicalHome = await protectedReal(home);
    for (const path of [value, directory]) {
      if (equalPath(path, dirname(path)) || insideMediaRoot(path, home) || insideMediaRoot(path, canonicalHome)) {
        return ignore("radice o cartella personale troppo ampia");
      }
    }
    for (const root of [ctx.workingDir, state, ...deps.protectedInputs(ctx)]) {
      const canonical = await protectedReal(root);
      protectedPaths.push(root, canonical);
      if ([root, canonical].some(path => [value, directory].some(candidate =>
        insideMediaRoot(path, candidate) || insideMediaRoot(candidate, path)))) {
        return ignore("cartella sovrapposta al progetto o a un percorso protetto");
      }
    }
  } catch { return ignore("cartella assente o non verificabile"); }

  // An absent language is normal (inventory decides). Once an entry exists,
  // even a dangling link must stop the request instead of silently falling back.
  for (const code of requested?.split("+") ?? ["ita", "eng"]) {
    ctx.signal.throwIfAborted();
    const file = join(directory, code + ".traineddata");
    try { await lstat(file); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    const target = await realpath(file);
    if (!local(target) || protectedPaths.some(path => insideMediaRoot(path, target)) ||
        !(await lstat(target)).isFile()) return refused();
  }
  return { directory };
}
