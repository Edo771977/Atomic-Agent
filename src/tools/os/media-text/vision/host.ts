import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, open, readdir, realpath, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, isAbsolute, join } from "node:path";
import { Refusal } from "./transport.js";
import { launchLinux, readLinuxOwner } from "./linux.js";
import { launchWindows, readWindowsOwner, lockBinary } from "./windows.js";

import type { Launch, Child } from "./child.js";

// Compare the objects, not the spelling (symlinks, case and DOS aliases).
export async function sameFile(a: string, b: string) {
  if (!isAbsolute(a) || !isAbsolute(b)) return false;
  const [x, y] = await Promise.all([stat(a, { bigint: true }), stat(b, { bigint: true })]);
  return x.isFile() && x.ino !== 0n && x.ino === y.ino && x.dev === y.dev;
}

export async function digest(path: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const file = await open(path, "r");
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || !before.ino) throw new Refusal("identity");
    const hash = createHash("sha256");
    for await (const chunk of file.createReadStream({ autoClose: false, highWaterMark: 1024 * 1024, signal })) hash.update(chunk);
    const after = await stat(path, { bigint: true });
    if (after.dev !== before.dev || after.ino !== before.ino || after.size !== before.size ||
      after.ctimeNs !== before.ctimeNs || after.mtimeNs !== before.mtimeNs) throw new Refusal("identity");
    return hash.digest("hex");
  } finally { await file.close(); }
}


import { release } from "./release.js";

export function checkDirectory(names: string[], allowed: string[]) {
  const valid = new Set(allowed);
  if (names.some(name => !valid.has(name)) || names.length !== valid.size) throw new Refusal("identity");
}

export async function checkLibraries(dir: string, libraries: Record<string, string>, hash: (path: string) => Promise<string>) {
  for (const [name, expected] of Object.entries(libraries)) {
    if (await hash(join(dir, name)) !== expected) throw new Refusal("identity");
  }
}

export async function checkParents(dir: string, root: string, uid: number,
  inspect: (path: string) => Promise<{uid: bigint; mode: bigint}>) {
  for (let path = dir; ; path = dirname(path)) {
    const s = await inspect(path);
    if (s.uid !== BigInt(uid) || (s.mode & 0o022n)) throw new Refusal("identity");
    if (path === root || dirname(path) === path) return;
  }
}

export async function requireSetpriv(probe = () => access("/usr/bin/setpriv", constants.X_OK)) {
  try { await probe(); }
  catch { throw new Refusal("unavailable", "Serve /usr/bin/setpriv (util-linux)."); }
}

export async function prepare(modelPath: string, mmprojPath: string, dir: string, signal: AbortSignal) {
  const installed = join(dir, "vision", "b13494", process.platform === "win32" ? "llama-server.exe" : "llama-server");
  const expected = process.platform === "win32" ? "b714cd757417b45d1a1f000fdf5846e8a6db426705e8de958c96209d78ceb743"
    : process.platform === "linux" ? "bdfb0e90cc5e2994cbff57e696be571bb6059cc83145e8cc63fdf6ea4f0facf5" : undefined;
  if (!expected || !isAbsolute(installed)) throw new Refusal("unavailable");
  const paths = await Promise.all([modelPath, mmprojPath, installed].map(p => realpath(p)));
  const [model, projector, binary] = paths as [string, string, string];
  const win = process.platform === "win32";
  const manifest = win ? release.win32 : release.linux;
  const folder = dirname(binary);
  const names = Object.keys(manifest);
  const libraries = names.map(name => join(folder, name));
  paths.push(...libraries);
  const root = await realpath(dir);
  if (!win) await requireSetpriv();
  async function snapshot() {
    checkDirectory(await readdir(folder), [...names, win ? "llama-server.exe" : "llama-server"]);
    if (!win) {
      for (const parent of new Set([folder, dirname(model), dirname(projector)])) {
        await checkParents(parent, root, process.getuid!(), async path => {
          const s = await lstat(path, { bigint: true });
          if (!s.isDirectory()) throw new Refusal("identity");
          return s;
        });
      }
    }
    return Promise.all(paths.map(async path => {
      const s = await lstat(path, { bigint: true });
      if (!s.isFile() || !s.ino) throw new Refusal("identity");
      return [s.dev, s.ino, s.ctimeNs, s.mtimeNs, s.size].join("/");
    }));
  }
  const before = await snapshot();
  const unchanged = async () => (await snapshot()).every((id, i) => id === before[i]);
  const weights = await digest(model, signal);
  const projection = await digest(projector, signal);
  const binaryHash = await digest(binary, signal);
  await checkLibraries(folder, manifest, path => digest(path, signal));
  return { libraries, binary, model, projector, expected, binaryHash, weights, projection, unchanged };
}

export function probePort(port: number): Promise<number> {
  const server = createServer(socket => socket.destroy());
  return new Promise((resolve, reject) => {
    server.once("error", () => reject(new Refusal("identity")));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      const address = server.address();
      server.close(() => address && typeof address !== "string" ? resolve(address.port) : reject(new Refusal("identity")));
    });
  });
}
export const choosePort = () => probePort(0);
export async function launch(spec: Launch, check: () => Promise<void>): Promise<Child> {
  if (process.platform !== "win32") {
    await check();
    return launchLinux(spec);
  }
  const unlock = lockFiles([spec.binary, ...(spec.lockedPaths ?? [])], lockBinary);
  try {
    await check();
    const child = launchWindows(spec);
    return {
      ...child,
      ready() { child.ready(); unlock(); },
      async stop() { try { await child.stop(); } finally { unlock(); } },
    };
  } catch (error) { unlock(); throw error; }
}

export function lockFiles(paths: string[], lock: (path: string) => () => unknown) {
  const held: (() => unknown)[] = [];
  const releaseAll = () => { while (held.length) held.pop()!(); };
  try { for (const path of paths) held.push(lock(path)); }
  catch (error) { releaseAll(); throw error; }
  return releaseAll;
}
export function owner(pid: number, port: number, peer?: number) {
  return process.platform === "win32" ? readWindowsOwner(port, peer) : readLinuxOwner(pid, port, peer);
}
