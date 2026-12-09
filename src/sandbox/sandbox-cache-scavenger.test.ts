import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createPrivateCache } from "./sandbox-private-cache.js";
import { scavengePrivateCaches, PRIVATE_CACHE_MIN_AGE, type CacheSweepHost } from "./sandbox-cache-scavenger.js";
let root: string, host: CacheSweepHost;
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "cache sweep città "))); vi.stubEnv("TMPDIR", root); vi.stubEnv("TEMP", root); vi.stubEnv("TMP", root);
  host = { uid: () => Number(lstatSync(root).uid), now: () => Date.now() + PRIVATE_CACHE_MIN_AGE + 10000, usage: () => ({ pids: new Set(), references: [] }) };
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });
it("removes a verified old orphan and accepts a normal fresh lease without removing it", () => {
  const orphan = createPrivateCache(); writeFileSync(join(orphan.path, "inert"), "normal data");
  expect(scavengePrivateCaches(root, host)).toEqual({ removed: 1, retained: 0 }); expect(existsSync(orphan.path)).toBe(false);
  const fresh = createPrivateCache(); host.now = () => Date.now(); expect(scavengePrivateCaches(root, host).removed).toBe(0); expect(existsSync(fresh.path)).toBe(true);
});
it.each(["owner", "cache-path", "census-error"])("keeps a lease when %s is live or indeterminate, then removes a verified orphan", kind => {
  const lease = createPrivateCache(); host.usage = () => {
    if (kind === "census-error") throw Error("unavailable");
    return { pids: new Set(kind === "owner" ? [process.pid] : []), references: kind === "cache-path" ? [lease.path + "/go"] : [] };
  };
  expect(scavengePrivateCaches(root, host).removed).toBe(0); expect(existsSync(lease.path)).toBe(true);
  host.usage = () => ({ pids: new Set(), references: [] }); expect(scavengePrivateCaches(root, host).removed).toBe(1);
});
it("ignores another owner and preserves explicit user caches without touching their data", () => {
  const lease = createPrivateCache(), originalUid = host.uid!(); host.uid = () => originalUid! + 1;
  expect(scavengePrivateCaches(root, host).removed).toBe(0); expect(existsSync(lease.path)).toBe(true);
  host.uid = () => originalUid; const user = join(root, "user cache"); mkdirSync(user);
  for (const name of ["GOMODCACHE", "CARGO_HOME", ".npmrc"]) writeFileSync(join(user, name), "keep");
  scavengePrivateCaches(root, host); for (const name of ["GOMODCACHE", "CARGO_HOME", ".npmrc"]) expect(readFileSync(join(user, name), "utf8")).toBe("keep");
});
it("never follows a planted symlink or a changed inode and removes the ordinary independent orphan", () => {
  const lease = createPrivateCache(), outside = join(root, "outside"); mkdirSync(outside); writeFileSync(join(outside, "keep"), "normal");
  renameSync(lease.path, lease.path + "-moved"); symlinkSync(outside, lease.path, process.platform === "win32" ? "junction" : "dir");
  const ordinary = createPrivateCache(); expect(scavengePrivateCaches(root, host).removed).toBe(1);
  expect(existsSync(ordinary.path)).toBe(false); expect(readFileSync(join(outside, "keep"), "utf8")).toBe("normal");
  expect(existsSync(lease.path + "-moved")).toBe(true);
});
it("refuses missing, forged or linked metadata without removing ordinary user files", () => {
  const lease = createPrivateCache(), marker = join(lease.path, ".lease.json");
  const value = JSON.parse(readFileSync(marker, "utf8")); writeFileSync(marker, JSON.stringify({ ...value, ino: "0" }));
  expect(scavengePrivateCaches(root, host).removed).toBe(0); expect(existsSync(lease.path)).toBe(true);
  writeFileSync(marker, JSON.stringify(value)); linkSync(marker, join(root, "linked metadata"));
  expect(scavengePrivateCaches(root, host).removed).toBe(0); unlinkSync(join(root, "linked metadata"));
  expect(scavengePrivateCaches(root, host).removed).toBe(1);
});
it.skipIf(process.platform !== "win32")("recovers an ordinary owned lease through real Windows 8.3 and non-C aliases", () => {
  const drive = ["R:", "S:", "T:", "U:", "V:", "W:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined();
  execFileSync("subst", [drive!, root]);
  try { vi.stubEnv("TEMP", drive! + "\\"); createPrivateCache(); expect(scavengePrivateCaches(drive! + "\\", host).removed).toBe(1); }
  finally { execFileSync("subst", [drive!, "/d"]); }
  const script = join(root, "short.vbs"); writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
  const short = execFileSync("cscript.exe", ["//Nologo", script, root], { encoding: "utf8", windowsHide: true }).trim(); expect(short).toContain("~");
  vi.stubEnv("TEMP", short); createPrivateCache(); expect(scavengePrivateCaches(short, host).removed).toBe(1);
});
it.skipIf(process.platform !== "linux")("reclaims a native non-root terminated creator using the real process census", () => {
  const module = new URL("./sandbox-private-cache.ts", import.meta.url).href;
  const output = execFileSync(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", `import {createPrivateCache} from ${JSON.stringify(module)};console.log(JSON.stringify(createPrivateCache()))`], { encoding: "utf8", env: { ...process.env, TMPDIR: root } });
  const lease = JSON.parse(output.trim()) as { path: string };
  const result = scavengePrivateCaches(root, { ...host, usage: undefined }); expect(result.removed).toBe(1); expect(existsSync(lease.path)).toBe(false);
});
