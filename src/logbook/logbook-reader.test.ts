import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { realpathSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, linkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogbookReader } from "./logbook-reader.js";
import { getStateSecretDirectories } from "../config/config-file.js";

const faults = vi.hoisted(() => ({ changedPath: "", extraByte: false, observed: [] as string[] }));
vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return { ...fs,
    lstatSync: (...args: Parameters<typeof fs.lstatSync>) => { faults.observed.push(String(args[0])); return fs.lstatSync(...args); },
    realpathSync: Object.assign((path: string) => fs.realpathSync(path), {
      native: (path: string) => path === faults.changedPath ? path + ".changed" : fs.realpathSync.native(path),
    }),
    readSync(fd: number, buf: Buffer, offset: number, length: number, position: null) {
      const n = fs.readSync(fd, buf, offset, length, position);
      if (faults.extraByte && n === 0 && length === 1) { buf[offset] = 32; return 1; }
      return n;
    },
  };
});
afterEach(() => { faults.changedPath = ""; faults.extraByte = false; });
let state: string, dir: string, file: string;
const day = "2026-12-07";
const entry = { at: day + "T12:00:00Z", app: "Editor", bundleId: null, text: "NOTE_SENTINEL" };
beforeEach(() => { state = mkdtempSync(join(tmpdir(), "logbook-reader-")); dir = join(state, "logbook"); mkdirSync(dir); file = join(dir, day+".jsonl"); writeFileSync(file, JSON.stringify(entry)+"\n"); });
afterEach(() => rmSync(state, { recursive: true, force: true }));
// Permission success is injected: these filesystem fixtures do not certify OS ACLs.
const make = (extra = {}) => createLogbookReader({ stateDir: state, memoryDisabled: () => false, canRead: () => true,
  permissions: () => true, mask: (text: string) => text.replaceAll("OPAQUE_PRIVATE_SECRET", "[masked]"), onUntrusted: vi.fn(), ...extra });
it("reads a day through a bounded untrusted frame", () => {
  const result = make().readDay(day, new AbortController().signal);
  expect(result.status).toBe("ok"); expect(result.output).toContain("NOTE_SENTINEL");
  expect(result.output).toMatch(/<<<UNTRUSTED EXTERNAL CONTENT [a-f0-9]{16}>>>/);
});
it("protects the entire canonical logbook store through the shared inventory", () => {
  expect(getStateSecretDirectories(state)).toContain(dir + (process.platform === "win32" ? "\\" : "/"));
});
it("refuses memory-disabled before checking paths or reading", () => {
  const canRead = vi.fn(); const result = make({ memoryDisabled: () => true, canRead }).readDay(day);
  expect(result.status).toBe("unavailable"); expect(canRead).not.toHaveBeenCalled();
});
it("refuses reads outside the host read scope", () => {
  const result = make({ canRead: () => false }).readDay(day);
  expect(result.status).toBe("unavailable"); expect(result.output).not.toContain("NOTE_SENTINEL");
});
it("refuses unknown or non-owner-only permissions", () => {
  expect(make({ permissions: () => false }).readDay(day).status).toBe("unavailable");
  expect(make({ permissions: () => { throw Error("sensitive-permission-detail"); } }).readDay(day).output).not.toContain("sensitive");
});
it("refuses a store junction or directory symlink leaving state", () => {
  const outside = join(state, "elsewhere"); mkdirSync(outside); writeFileSync(join(outside, day+".jsonl"), JSON.stringify(entry));
  rmSync(dir, { recursive: true }); symlinkSync(outside, dir, process.platform === "win32" ? "junction" : "dir");
  expect(make().readDay(day).status).toBe("unavailable");
});
it("refuses a linked day file", () => {
  const other = join(dir, "other"); linkSync(file, other);
  expect(make().readDay(day).status).toBe("unavailable");
});
it.each(["../escape", "2026-02-30", "2026-1-01", "2026-12-07/child"])("refuses an invalid day: %s", value => {
  expect(make().readDay(value).status).toBe("unavailable");
});
it("refuses a day above the byte cap", () => {
  writeFileSync(file, (JSON.stringify({ ...entry, text: "x".repeat(3000) }) + "\n").repeat(400)); expect(make().readDay(day).status).toBe("unavailable");
});
it("refuses too many entries", () => {
  writeFileSync(file, (JSON.stringify(entry)+"\n").repeat(1001)); expect(make().readDay(day).status).toBe("unavailable");
});
it("refuses an oversized entry instead of silently cutting source records", () => {
  writeFileSync(file, JSON.stringify({ ...entry, text: "é".repeat(2049) })); expect(make().readDay(day).status).toBe("unavailable");
});
it("masks complete records before projection cuts", () => {
  writeFileSync(file, Array.from({length: 50}, () => JSON.stringify({ ...entry, text: "é".repeat(500)+"OPAQUE_PRIVATE_SECRET" })).join("\n"));
  const result = make().readDay(day); expect(result.status).toBe("ok"); expect(result.output).not.toContain("OPAQUE_PRIVATE");
  expect(Buffer.byteLength(result.output)).toBeLessThanOrEqual(16000); expect(result.output).toContain("<<<END UNTRUSTED");
});
it("rechecks memory, scope and cancellation before returning any content", () => {
  let disabled = false;
  expect(make({ mask: (text: string) => { disabled = true; return text; }, memoryDisabled: () => disabled }).readDay(day).status).toBe("unavailable");
  let allowed = true;
  expect(make({ mask: (text: string) => { allowed = false; return text; }, canRead: () => allowed }).readDay(day).status).toBe("unavailable");
  expect(make().readDay(day, AbortSignal.abort()).status).toBe("unavailable");
});
it("has no capture, writer, deletion, settings activation or cloud query surface", () => {
  expect(Object.keys(make())).toEqual(["readDay"]);
  const onUntrusted = vi.fn(); const reader = make({ onUntrusted }); expect(onUntrusted).not.toHaveBeenCalled();
  reader.readDay(day); expect(onUntrusted).toHaveBeenCalledOnce();
});
it("refuses if taint observation fails without logging source text", () => {
  const result = make({ onUntrusted: () => { throw Error("NOTE_SENTINEL"); } }).readDay(day);
  expect(result.status).toBe("unavailable"); expect(result.output).not.toContain("NOTE_SENTINEL");
});

it("accepts a linked ancestor but refuses a linked state directory", () => {
  const real = join(state, "real");
  const actual = join(real, "private");
  mkdirSync(join(actual, "logbook"), { recursive: true });
  writeFileSync(join(actual, "logbook", day + ".jsonl"), JSON.stringify(entry));
  const alias = join(state, "alias");
  symlinkSync(real, alias, process.platform === "win32" ? "junction" : "dir");
  expect(make({ stateDir: join(alias, "private") }).readDay(day).status).toBe("ok");
  const linkedState = join(state, "linked-state");
  symlinkSync(actual, linkedState, process.platform === "win32" ? "junction" : "dir");
  expect(make({ stateDir: linkedState }).readDay(day).status).toBe("unavailable");
});
it("checks privacy of state itself independently of its children", () => {
  const permissions = (_path: string, directory: boolean) => !directory || _path.endsWith("logbook");
  expect(make({ permissions }).readDay(day).status).toBe("unavailable");
});
it("refuses a day resolving elsewhere even if its stat remains stable", () => {
  faults.changedPath = realpathSync.native(file);
  expect(make().readDay(day).status).toBe("unavailable");
});
it("refuses an extra byte read even with unchanged stat metadata", () => {
  faults.extraByte = true;
  expect(make().readDay(day).status).toBe("unavailable");
});


it("does not observe state at construction or while memory is disabled", () => {
  faults.observed = [];
  const reader = make({ memoryDisabled: () => true });
  expect(faults.observed).toEqual([]);
  expect(reader.readDay(day).status).toBe("unavailable");
  expect(faults.observed).toEqual([]);
});
it("refuses when permissions fail only on logbook, with state and day otherwise admitted", () => {
  const canonicalDir = realpathSync.native(dir);
  const permissions = vi.fn((path: string) => path !== canonicalDir);
  expect(make({ permissions }).readDay(day).status).toBe("unavailable");
  expect(permissions).toHaveBeenCalledWith(realpathSync.native(state), true);
  expect(permissions).toHaveBeenCalledWith(canonicalDir, true);
  expect(permissions.mock.calls.some(([path]) => path === realpathSync.native(file))).toBe(false);
});
