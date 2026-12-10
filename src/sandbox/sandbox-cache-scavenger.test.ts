import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createPrivateCache } from "./sandbox-private-cache.js";
import { readPrivateCacheUsageAsync } from "./sandbox-cache-users.js";
import * as sweepModule from "./sandbox-cache-scavenger.js";
import { scavengePrivateCaches, PRIVATE_CACHE_MIN_AGE, type CacheSweepHost } from "./sandbox-cache-scavenger.js";
let root: string, host: CacheSweepHost;
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "cache sweep città "))); vi.stubEnv("TMPDIR", root); vi.stubEnv("TEMP", root); vi.stubEnv("TMP", root);
  host = { uid: () => Number(lstatSync(root).uid), now: () => Date.now() + PRIVATE_CACHE_MIN_AGE + 10000, usage: () => ({ pids: new Set(), references: [] }), creatorAlive: () => false };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });
it("removes a verified old orphan and accepts a normal fresh lease without removing it", async () => {
  const orphan = createPrivateCache(); writeFileSync(join(orphan.path, "inert"), "normal data");
  expect((await scavengePrivateCaches(root, host))).toEqual({ removed: 1, retained: 0 }); expect(existsSync(orphan.path)).toBe(false);
  const fresh = createPrivateCache(); host.now = () => Date.now(); expect((await scavengePrivateCaches(root, host)).removed).toBe(0); expect(existsSync(fresh.path)).toBe(true);
});
it.each(["owner", "cache-path", "census-error"])("keeps a lease when %s is live or indeterminate, then removes a verified orphan", async kind => {
  const lease = createPrivateCache(); host.usage = () => {
    if (kind === "census-error") throw Error("unavailable");
    return { pids: new Set(kind === "owner" ? [process.pid] : []), references: kind === "cache-path" ? [lease.path + "/go"] : [] };
  };
  expect((await scavengePrivateCaches(root, host)).removed).toBe(0); expect(existsSync(lease.path)).toBe(true);
  host.usage = () => ({ pids: new Set(), references: [] }); expect((await scavengePrivateCaches(root, host)).removed).toBe(1);
});
it("ignores another owner and preserves explicit user caches without touching their data", async () => {
  const lease = createPrivateCache(), originalUid = host.uid!(); host.uid = () => originalUid! + 1;
  expect((await scavengePrivateCaches(root, host)).removed).toBe(0); expect(existsSync(lease.path)).toBe(true);
  host.uid = () => originalUid; const user = join(root, "user cache"); mkdirSync(user);
  for (const name of ["GOMODCACHE", "CARGO_HOME", ".npmrc"]) writeFileSync(join(user, name), "keep");
  (await scavengePrivateCaches(root, host)); for (const name of ["GOMODCACHE", "CARGO_HOME", ".npmrc"]) expect(readFileSync(join(user, name), "utf8")).toBe("keep");
});
it("never follows a planted symlink or a changed inode and removes the ordinary independent orphan", async () => {
  const lease = createPrivateCache(), outside = join(root, "outside"); mkdirSync(outside); writeFileSync(join(outside, "keep"), "normal");
  renameSync(lease.path, lease.path + "-moved"); symlinkSync(outside, lease.path, process.platform === "win32" ? "junction" : "dir");
  const ordinary = createPrivateCache(); expect((await scavengePrivateCaches(root, host)).removed).toBe(1);
  expect(existsSync(ordinary.path)).toBe(false); expect(readFileSync(join(outside, "keep"), "utf8")).toBe("normal");
  expect(existsSync(lease.path + "-moved")).toBe(true);
});
it("refuses missing, forged or linked metadata without removing ordinary user files", async () => {
  const lease = createPrivateCache(), marker = join(lease.path, ".lease.json");
  const value = JSON.parse(readFileSync(marker, "utf8")); writeFileSync(marker, JSON.stringify({ ...value, ino: "0" }));
  expect((await scavengePrivateCaches(root, host)).removed).toBe(0); expect(existsSync(lease.path)).toBe(true);
  writeFileSync(marker, JSON.stringify(value)); linkSync(marker, join(root, "linked metadata"));
  expect((await scavengePrivateCaches(root, host)).removed).toBe(0); unlinkSync(join(root, "linked metadata"));
  expect((await scavengePrivateCaches(root, host)).removed).toBe(1);
});
it.skipIf(process.platform !== "win32")("recovers an ordinary owned lease through real Windows 8.3 and non-C aliases", async () => {
  const drive = ["R:", "S:", "T:", "U:", "V:", "W:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined();
  execFileSync("subst", [drive!, root]);
  try { vi.stubEnv("TEMP", drive! + "\\"); createPrivateCache(); expect((await scavengePrivateCaches(drive! + "\\", host)).removed).toBe(1); }
  finally { execFileSync("subst", [drive!, "/d"]); }
  const script = join(root, "short.vbs"); writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
  const short = execFileSync("cscript.exe", ["//Nologo", script, root], { encoding: "utf8", windowsHide: true }).trim(); expect(short).toContain("~");
  vi.stubEnv("TEMP", short); createPrivateCache(); expect((await scavengePrivateCaches(short, host)).removed).toBe(1);
});
it.skipIf(process.platform !== "linux" || process.getuid?.() === 0)("reclaims a native non-root terminated creator using the real process census", async () => {
  const module = new URL("./sandbox-private-cache.ts", import.meta.url).href;
  const output = execFileSync(process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", `import {createPrivateCache} from ${JSON.stringify(module)};console.log(JSON.stringify(createPrivateCache()))`], { encoding: "utf8", env: { ...process.env, TMPDIR: root } });
  const lease = JSON.parse(output.trim()) as { path: string };
  // Native /proc reads, scoped to this test process and the terminated creator.
  // Unrelated same-UID host churn is not a dependency of this filesystem proof.
  const creator = JSON.parse(readFileSync(join(lease.path, ".lease.json"), "utf8")) as { pid: number };
  const linuxPids = () => [process.pid, creator.pid];
  const result = await scavengePrivateCaches(root, { ...host, usage: () => readPrivateCacheUsageAsync(host.uid!()!, { linuxPids }) }); expect(result.removed).toBe(1); expect(existsSync(lease.path)).toBe(false);
});

it.each(["recent", "metadata missing", "creator alive", "creator unknown"])("does not start a census for a sole %s lease", async kind => {
  const lease = createPrivateCache(), usage = vi.fn(() => ({ pids: new Set<number>(), references: [] })); host.usage = usage;
  if (kind === "recent") host.now = () => Date.now();
  if (kind === "metadata missing") unlinkSync(join(lease.path, ".lease.json"));
  if (kind === "creator alive") host.creatorAlive = undefined; // real process.kill(pid, 0), current creator is alive
  if (kind === "creator unknown") host.creatorAlive = () => { throw Error("unavailable creator identity"); };
  expect((await scavengePrivateCaches(root, host)).removed).toBe(0); expect(usage).not.toHaveBeenCalled(); expect(existsSync(lease.path)).toBe(true);
});
it("only ESRCH is a dead creator; EPERM retains the lease without a census", async () => {
  const lease = createPrivateCache(), usage = vi.fn(() => ({ pids: new Set<number>(), references: [] })); host.usage = usage; host.creatorAlive = undefined;
  const kill = vi.spyOn(process, "kill").mockImplementation(() => { throw Object.assign(Error("unavailable"), { code: "EPERM" }); });
  expect((await scavengePrivateCaches(root, host)).removed).toBe(0); expect(usage).not.toHaveBeenCalled(); expect(existsSync(lease.path)).toBe(true);
  expect(kill).toHaveBeenCalledWith(process.pid, 0);
  kill.mockImplementation(() => { throw Object.assign(Error("gone"), { code: "ESRCH" }); });
  expect((await scavengePrivateCaches(root, host)).removed).toBe(1); expect(usage).toHaveBeenCalledTimes(1);
});
it("defers the sweep until after the runtime result can be observed", async () => {
  vi.useFakeTimers();
  const schedule = Reflect.get(sweepModule, "schedulePrivateCacheSweep") as (run: () => unknown) => void;
  expect(typeof schedule).toBe("function"); const sweep = vi.fn(() => { throw Error("injected census failure"); });
  const runtime = await Promise.resolve().then(() => { schedule(sweep); return { ready: true }; });
  expect(runtime.ready).toBe(true); expect(sweep).not.toHaveBeenCalled();
  await vi.runAllTimersAsync(); expect(sweep).toHaveBeenCalledTimes(1);
});

it.each(["EACCES", "uncertain after churn"])("retains the lease after final census uncertainty: %s", async code => {
  const lease = createPrivateCache(); host.usage = vi.fn(() => { throw Object.assign(Error("inert census uncertainty"), { code }); });
  expect((await scavengePrivateCaches(root, host))).toEqual({ removed: 0, retained: 1 });
  expect(existsSync(lease.path)).toBe(true); expect(host.usage).toHaveBeenCalledTimes(1);
});

it("contains a rejected asynchronous sweep after runtime construction", async () => {
  vi.useFakeTimers(); const sweep = vi.fn(async () => { throw Error("inert async census failure"); });
  const ready = await Promise.resolve().then(() => { sweepModule.schedulePrivateCacheSweep(sweep); return true; });
  expect(ready).toBe(true); expect(sweep).not.toHaveBeenCalled();
  await vi.runAllTimersAsync(); expect(sweep).toHaveBeenCalledOnce();
});
