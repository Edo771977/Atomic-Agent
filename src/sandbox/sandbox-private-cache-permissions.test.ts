import { chmodSync, existsSync, fchmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createPrivateCache, cleanupPrivateCache } from "./sandbox-private-cache.js";
const cleanup: (() => void)[] = [];
vi.mock("node:fs", async original => {
  const actual = await original<typeof import("node:fs")>();
  return { ...actual, rmSync: vi.fn(actual.rmSync), chmodSync: vi.fn(actual.chmodSync), fchmodSync: vi.fn(actual.fchmodSync) };
});
afterEach(() => cleanup.splice(0).reverse().forEach(fn => fn()));
it("retains Go-style cache directories on denied removal without changing permissions through links", () => {
  const lease = createPrivateCache(), outside = mkdtempSync(join(tmpdir(), "cache outside fixture "));
  const module = join(lease.path, "modules"), version = join(module, "fixture@v1");
  mkdirSync(version, { recursive: true });
  writeFileSync(join(version, "inert.txt"), "cached fixture");
  writeFileSync(join(outside, "keep"), "outside fixture"); chmodSync(join(outside, "keep"), 0o444);
  linkSync(join(outside, "keep"), join(version, "hard-link"));
  symlinkSync(outside, join(version, "link"), process.platform === "win32" ? "junction" : "dir");
  chmodSync(version, 0o555); chmodSync(module, 0o555); chmodSync(outside, 0o555);
  cleanup.push(() => { chmodSync(outside, 0o700); rmSync(outside, { recursive: true, force: true }); });
  cleanup.push(() => { if (existsSync(lease.path)) { chmodSync(module, 0o700); chmodSync(version, 0o700); rmSync(lease.path, { recursive: true, force: true }); } });
  const versionMode = statSync(version).mode, outsideMode = statSync(outside).mode, keepMode = statSync(join(outside, "keep")).mode;
  vi.mocked(rmSync).mockImplementationOnce(() => { throw Object.assign(Error("inert Go removal denied"), { code: "EACCES" }); });
  vi.mocked(chmodSync).mockClear(); vi.mocked(fchmodSync).mockClear();
  expect(cleanupPrivateCache(lease)).toBe(false);
  expect(existsSync(lease.path)).toBe(true);
  expect(readFileSync(join(outside, "keep"), "utf8")).toBe("outside fixture");
  expect(statSync(version).mode).toBe(versionMode);
  expect(statSync(outside).mode).toBe(outsideMode);
  expect(statSync(join(outside, "keep")).mode).toBe(keepMode);
  expect(chmodSync).not.toHaveBeenCalled(); expect(fchmodSync).not.toHaveBeenCalled();
});
it("still removes a normal writable owned lease", () => {
  const lease = createPrivateCache(); writeFileSync(join(lease.path, "inert.txt"), "ordinary cache");
  try { expect(cleanupPrivateCache(lease)).toBe(true); expect(existsSync(lease.path)).toBe(false); }
  finally { rmSync(lease.path, { recursive: true, force: true }); }
});
it.each(["EACCES", "EPERM"])("retains the lease on %s without chmod or modifying outside fixture data", code => {
  const lease = createPrivateCache(), outside = mkdtempSync(join(tmpdir(), "cache denial fixture "));
  const nested = join(lease.path, "modules"); mkdirSync(nested);
  writeFileSync(join(nested, "inert.txt"), "cached fixture");
  writeFileSync(join(outside, "keep"), "outside fixture");
  symlinkSync(outside, join(nested, "link"), process.platform === "win32" ? "junction" : "dir");
  const before = statSync(outside).mode;
  const remove = vi.mocked(rmSync), chmod = vi.mocked(chmodSync), fchmod = vi.mocked(fchmodSync);
  remove.mockClear(); chmod.mockClear(); fchmod.mockClear();
  remove.mockImplementationOnce(() => { throw Object.assign(Error("inert removal denied"), { code }); });
  try {
    expect(cleanupPrivateCache(lease)).toBe(false);
    expect(remove).toHaveBeenCalledExactlyOnceWith(lease.path, { recursive: true });
    expect(existsSync(lease.path)).toBe(true);
    expect(readFileSync(join(nested, "inert.txt"), "utf8")).toBe("cached fixture");
    expect(readFileSync(join(outside, "keep"), "utf8")).toBe("outside fixture");
    expect(statSync(outside).mode).toBe(before);
    expect(chmod).not.toHaveBeenCalled(); expect(fchmod).not.toHaveBeenCalled();
  } finally { rmSync(lease.path, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); }
});
