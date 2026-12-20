import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { constants, statSync } from "node:fs";
import { access, lstat, open, readdir, readFile, readlink, realpath, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, isAbsolute, join } from "node:path";
import { userInfo } from "node:os";
import { identityDetails, Refusal } from "./transport.js";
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


import { aliases, optionalFiles, release } from "./release.js";

const invalidFile = (name: string) => new Refusal("identity",
  /\.dll$|\.so(?:\.|$)/i.test(name) ? identityDetails.library : identityDetails.extra);

export function checkDirectory(names: string[], allowed: string[]) {
  const valid = new Set(allowed);
  if (names.some(name => !valid.has(name))) throw new Refusal("identity", identityDetails.extra);
  for (const name of allowed) if (!names.includes(name)) throw invalidFile(name);
}

type Manifest = Readonly<Record<string, string>>;

export function installedFiles(names: string[], server: string, required: Manifest, optional: Manifest) {
  const files = {...required};
  for (const name of names) if (Object.hasOwn(optional, name)) files[name] = optional[name]!;
  checkDirectory(names, [server, ...Object.keys(files)]);
  return files;
}

export function checkAlias(name: string, target: string) {
  if (!Object.hasOwn(aliases, name) || aliases[name] !== target) throw invalidFile(name);
}

export async function checkLibraries(dir: string, libraries: Manifest, hash: (path: string) => Promise<string>) {
  for (const [name, expected] of Object.entries(libraries)) {
    if (await hash(join(dir, name)) !== expected) throw invalidFile(name);
  }
}

export function privateGroup(gid: bigint, primary: number, user: string, groups: string, passwd: string) {
  if (!user || gid !== BigInt(primary)) return false;
  const rows = groups.split("\n").map(line => line.split(":")).filter(row => row[2] === String(gid) || row[0] === user);
  const group = rows[0];
  if (rows.length !== 1 || group?.length !== 4 || group[0] !== user || group[2] !== String(gid) ||
      (group[3] !== "" && group[3] !== user)) return false;
  // Primary membership is implicit, not necessarily listed in /etc/group.
  const members = passwd.split("\n").map(line => line.split(":")).filter(row => row[3] === String(gid));
  return members.length === 1 && members[0]?.[0] === user;
}

async function verifyPrivateGroup(gid: bigint) {
  try {
    const groups = await readFile("/etc/group", "utf8");
    const passwd = await readFile("/etc/passwd", "utf8");
    const user = userInfo().username;
    if (!groups.split("\n").some(row => row.split(":")[2] === String(gid)) ||
        !passwd.split("\n").some(row => row.startsWith(user + ":"))) return undefined;
    return privateGroup(gid, process.getgid!(), user, groups, passwd);
  } catch { return undefined; }
}

const libcPaths = [
  "/lib/x86_64-linux-gnu/libc.so.6",
  "/usr/lib/x86_64-linux-gnu/libc.so.6",
  "/lib64/libc.so.6",
  "/usr/lib64/libc.so.6",
  "/usr/lib/libc.so.6",
];

function trustedSystemFile(path: string) {
  try {
    const file = statSync(path);
    return file.isFile() && file.uid === 0 && !(file.mode & 0o022);
  } catch { return false; }
}

// Node 25.7 has no node:ffi. Accept only the complete base ACL, including
// the final separator. A mask, named entry or default ACL fails the match.
function baseAclOnly(path: string) {
  const reader = ["/usr/bin/getfacl", "/bin/getfacl"].find(trustedSystemFile);
  if (!reader) return false;
  return new Promise<boolean>(resolve => {
    execFile(reader, ["-cpn", "--", path], {
      env: { LC_ALL: "C" }, timeout: 1000, maxBuffer: 65536, encoding: "utf8",
    }, (error, output, warnings) => {
      resolve(!error && !warnings &&
        /^user::[r-][w-][x-]\ngroup::[r-][w-][x-]\nother::[r-][w-][x-]\n\n$/.test(output));
    });
  });
}

// On Linux the group bits can represent an ACL mask. Never infer absence
// from a failed lookup, an unsupported ABI or a truncated attribute list.
function noAcl(path: string) {
  try {
    if (process.platform !== "linux" || process.arch !== "x64") return false;
    type Ffi = { dlopen(path: string, specs: object): {
      functions: { listxattr(path: Buffer, names: Buffer, size: bigint): bigint };
    } };
    const ffi = process.getBuiltinModule("node:ffi") as unknown as Ffi | undefined;
    if (!ffi) return baseAclOnly(path);
    const libc = libcPaths.find(trustedSystemFile);
    if (!libc) return false;
    const { listxattr } = ffi.dlopen(libc, {
      listxattr: { arguments: ["buffer", "buffer", "uint64"], return: "int64" },
    }).functions;
    const names = Buffer.alloc(65536);
    const size = listxattr(Buffer.from(path + "\0"), names, BigInt(names.length));
    return size >= 0n && size <= BigInt(names.length) &&
      !names.toString("latin1", 0, Number(size)).split("\0").some(name =>
        name === "system.posix_acl_access" || name === "system.posix_acl_default");
  } catch { return false; }
}

type Permissions = {uid: bigint; gid: bigint; mode: bigint};

export async function checkPermissions(path: string, s: Permissions, uid: number,
  verify = verifyPrivateGroup, clear = noAcl) {
  if (s.uid !== 0n && s.uid !== BigInt(uid)) throw new Refusal("identity", identityDetails.owner);
  if (s.mode & 0o002n) throw new Refusal("identity", identityDetails.writable);
  if (!(s.mode & 0o020n)) return;
  if (!await clear(path)) throw new Refusal("identity", identityDetails.acl);
  const privateOwner = s.uid !== 0n && await verify(s.gid);
  if (privateOwner === undefined) throw new Refusal("identity", identityDetails.group);
  if (!privateOwner) throw new Refusal("identity", identityDetails.writable);
}

export async function checkParents(dir: string, uid: number,
  inspect: (path: string) => Promise<Permissions>, verify = verifyPrivateGroup, clear = noAcl) {
  for (let path = dir; ; path = dirname(path)) {
    const s = await inspect(path);
    await checkPermissions(path, s, uid, verify, clear);
    if (s.uid === 0n) return;
    if (dirname(path) === path) throw new Refusal("identity", identityDetails.owner);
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
  const folder = dirname(binary);
  const manifest = installedFiles(await readdir(folder), win ? "llama-server.exe" : "llama-server",
    win ? release.win32 : release.linux, win ? optionalFiles.win32 : optionalFiles.linux);
  const names = Object.keys(manifest);
  const libraries = names.map(name => join(folder, name));
  paths.push(...libraries);
  if (!win) await requireSetpriv();
  async function snapshot() {
    checkDirectory(await readdir(folder), [...names, win ? "llama-server.exe" : "llama-server"]);
    if (!win) {
      for (const parent of new Set([folder, dirname(model), dirname(projector)])) {
        await checkParents(parent, process.getuid!(), async path => {
          const s = await lstat(path, { bigint: true });
          if (!s.isDirectory()) throw new Refusal("identity");
          return s;
        });
      }
    }
    return Promise.all(paths.map(async (path, index) => {
      const s = await lstat(path, { bigint: true });
      const name = names[index - 3];
      if (!win && name && s.isSymbolicLink()) {
        const target = await readlink(path);
        checkAlias(name, target);
        if (!Object.hasOwn(manifest, target) || !s.ino) throw invalidFile(name);
      } else if (!s.isFile() || !s.ino) {
        throw name ? invalidFile(name) : new Refusal("identity");
      } else if (!win) {
        await checkPermissions(path, s, process.getuid!());
      }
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
