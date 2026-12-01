import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, relative, win32 } from "node:path";
import { promisify } from "node:util";
import { downloadFile } from "../../local-llm/downloads/download-file.js";
import { isOfflineNetwork } from "../../llm/offline-network.js";
import { readAdmittedFile } from "../read-scope/read-admitted-file.js";
import { DIARIZE_MEMBERS, type DiarizeMember } from "./diarize-members.js";
import { DIARIZE_MODELS, diarizeAssetUrl, diarizeDir, diarizeModelPath, managedDiarizeBinary, managedDiarizeDir, type DiarizeAsset, type DiarizeModel } from "./diarize-release.js";

export type DiarizeDownloadItem = "engine" | "segmentation" | "embedding";
export interface DiarizeInstallProgress { item: DiarizeDownloadItem; transferred: number; total: number }
export interface DiarizeInstallDeps {
  download?: (url: string, dest: string, opts: { signal: AbortSignal; onProgress: (transferred: number, total: number) => void }) => Promise<void>;
  /** Inert fixtures supply their own cryptographic manifest and member reader. */
  members?: readonly DiarizeMember[];
  readMember?: (archive: string, name: string, limit: number, signal: AbortSignal) => Promise<Buffer>;
}
export interface DiarizeInstallOptions {
  signal: AbortSignal;
  onProgress?: (p: DiarizeInstallProgress) => void;
  deps?: DiarizeInstallDeps;
}
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";

async function canonicalDir(root: string, ...segments: string[]): Promise<string> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  let current = await realpath(root);
  for (const segment of segments) {
    current = join(current, segment);
    await mkdir(current, { mode: 0o700 }).catch(e => { if (e.code !== "EEXIST") throw e; });
    if (!(await lstat(current)).isDirectory() || relative(current, await realpath(current))) throw new Error("Unsafe installation directory");
  }
  return current;
}

async function matches(path: string, bytes: number, digest: string, signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted();
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size !== bytes) return false;
    return sha256(await readAdmittedFile(path, bytes, signal)) === digest;
  } catch (e) { signal.throwIfAborted(); if (missing(e)) return false; throw e; }
}

const defaultDownload: NonNullable<DiarizeInstallDeps["download"]> = (url, dest, options) =>
  downloadFile(url, dest, { signal: options.signal, connections: 1, onProgress: (_pct, count, total) => options.onProgress(count, total) });

async function downloadVerified(dest: string, item: DiarizeDownloadItem, url: string, size: number, digest: string, opts: DiarizeInstallOptions) {
  if (isOfflineNetwork()) throw new Error("Offline mode prevents installation");
  const exceeded = new AbortController();
  const signal = AbortSignal.any([opts.signal, exceeded.signal]);
  signal.throwIfAborted();
  await (opts.deps?.download ?? defaultDownload)(url, dest, { signal, onProgress: (transferred, total) => {
    if (transferred > size || total > size) { exceeded.abort(); return; }
    opts.onProgress?.({ item, transferred, total: size });
  } });
  signal.throwIfAborted();
  if (!await matches(dest, size, digest, signal)) throw new Error("Download failed the size or SHA-256 check");
}

const exec = promisify(execFile);
/** System tar writes one pinned member to stdout. Archive paths and links never write into the filesystem. */
const readMember: NonNullable<DiarizeInstallDeps["readMember"]> = async (archive, name, limit, signal) => {
  const system = process.env.SystemRoot ?? "C:\\Windows";
  const windows = process.platform === "win32";
  const tar = windows ? win32.join(system, "System32", "tar.exe") : "/usr/bin/tar";
  const env = windows ? { SystemRoot: system, Path: win32.join(system, "System32") } : { PATH: "/usr/bin:/bin", LC_ALL: "C" };
  const { stdout } = await exec(tar, ["-xOjf", archive, name], { env, signal, maxBuffer: limit + 1, timeout: 60_000, killSignal: "SIGKILL", windowsHide: true, encoding: "buffer" });
  return stdout;
};

async function verifiedEngine(dir: string, members: readonly DiarizeMember[], signal: AbortSignal): Promise<boolean> {
  try {
    for (const sub of ["bin", "lib"]) {
      const expected = new Set(members.filter(([path]) => path.startsWith(sub + "/")).map(([path]) => basename(path)));
      const entries = await readdir(join(dir, sub), { withFileTypes: true });
      if (entries.length !== expected.size || entries.some(e => !e.isFile() || !expected.has(e.name))) return false;
    }
    for (const [path, size, hash] of members) if (!await matches(join(dir, path), size, hash, signal)) return false;
    return true;
  } catch (e) { if (missing(e)) return false; throw e; }
}

export async function verifyDiarizeInstall(data: string, asset: DiarizeAsset, signal: AbortSignal): Promise<boolean> {
  const root = await realpath(data);
  if (!await verifiedEngine(managedDiarizeDir(root), DIARIZE_MEMBERS[asset.name]!, signal)) return false;
  for (const model of DIARIZE_MODELS) if (!await matches(diarizeModelPath(root, model), model.sizeBytes, model.sha256, signal)) return false;
  return true;
}

export async function installDiarizeEngine(data: string, asset: DiarizeAsset, platform: NodeJS.Platform, opts: DiarizeInstallOptions): Promise<string> {
  const root = await canonicalDir(data, "diarize", "bin");
  const target = managedDiarizeDir(await realpath(data));
  const binary = managedDiarizeBinary(await realpath(data), platform);
  const members = opts.deps?.members ?? DIARIZE_MEMBERS[asset.name];
  if (!members?.length) throw new Error("Unrecognized diarizer release");
  if (await verifiedEngine(target, members, opts.signal)) return binary;
  const staging = await mkdtemp(join(root, ".install-"));
  const ready = join(staging, "ready"), backup = join(staging, "old");
  try {
    const archive = join(staging, "archive");
    await downloadVerified(archive, "engine", diarizeAssetUrl(asset), asset.sizeBytes, asset.sha256, opts);
    await mkdir(join(ready, "bin"), { recursive: true, mode: 0o700 });
    await mkdir(join(ready, "lib"), { mode: 0o700 });
    for (const [path, size, hash] of members) {
      opts.signal.throwIfAborted();
      const name = asset.name.slice(0, -".tar.bz2".length) + "/" + path;
      const bytes = await (opts.deps?.readMember ?? readMember)(archive, name, size, opts.signal);
      if (bytes.length !== size || sha256(bytes) !== hash) throw new Error("Archive member failed the size or SHA-256 check");
      await writeFile(join(ready, path), bytes, { mode: 0o700, flag: "wx" });
    }
    opts.signal.throwIfAborted();
    let hadTarget = true;
    try { await rename(target, backup); } catch (e) { if (!missing(e)) throw e; hadTarget = false; }
    try { await rename(ready, target); } catch (e) { if (hadTarget) await rename(backup, target); throw e; }
    return binary;
  } finally { await rm(staging, { recursive: true, force: true }); }
}

export async function installDiarizeModel(data: string, model: DiarizeModel, opts: DiarizeInstallOptions): Promise<string> {
  const root = await canonicalDir(data, "diarize"), target = join(root, model.file);
  if (await matches(target, model.sizeBytes, model.sha256, opts.signal)) return target;
  const staging = await mkdtemp(join(root, ".model-"));
  try {
    const pending = join(staging, "model");
    await downloadVerified(pending, model.role, model.url, model.sizeBytes, model.sha256, opts);
    await rename(pending, target);
    return target;
  } finally { await rm(staging, { recursive: true, force: true }); }
}

export async function removeDiarize(data: string): Promise<void> {
  await rm(diarizeDir(data), { recursive: true, force: true });
}
