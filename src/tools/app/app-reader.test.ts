import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as fileIO from "node:fs/promises";
import { join } from "node:path";
import type { ToolContext } from "../tool-registry.js";
import type { ReadTargetCheck } from "../read-scope/confine-reads.js";
import { serializeAppManifest, APP_MAX_BYTES } from "./app-format.js";
import { createAppReader, type AppReadDependencies } from "./app-reader.js";

vi.mock("node:fs/promises", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, open: vi.fn(actual.open) };
});

let root: string, state: string, outside: string, ctx: ToolContext, deps: AppReadDependencies;
const id = "normal-app";
const page = "<html><script>globalThis.APP_READER_EXECUTED=true</script>normal SECRET</html>";
function save(name = id, html = page) {
  const directory = join(state, "apps", name); mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "index.html"), html);
  const app = { version: 1 as const, id: name, name: "App di città", createdAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-01T10:00:00.000Z", bytes: Buffer.byteLength(html), entry: "index.html" as const };
  writeFileSync(join(directory, "app.json"), serializeAppManifest(app));
  return directory;
}
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "apps project with spaces ")));
  state = join(root, "nested", "state"); outside = join(root, "outside"); mkdirSync(outside);
  ctx = { workingDir: join(root, "nested"), sessionId: "apps-reader", stepIndex: 0, signal: new AbortController().signal };
  deps = { stateDir: () => state, memoryEnabled: () => true, readRoots: () => [ctx.workingDir], protectedInputs: () => [], checkRead: vi.fn<ReadTargetCheck>(async () => null), maskOutput: text => text.replaceAll("SECRET", "[masked]") };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

it("reads inert HTML as masked untrusted data and lists only projected metadata", async () => {
  save(); const reader = createAppReader(deps);
  const result = await reader.read(id, ctx);
  expect(result.kind).toBe("app"); expect(result.untrusted).toBe(true);
  expect(result.html).toBe(page.replaceAll("SECRET", "[masked]"));
  expect((globalThis as Record<string, unknown>).APP_READER_EXECUTED).toBeUndefined();
  expect(result.app.id).toBe(id);
  expect(await reader.list(ctx)).toMatchObject({ apps: [{ id }], truncated: false, untrusted: true });
  expect(deps.checkRead).toHaveBeenCalledWith("app.read", { path: join(state, "apps", id, "index.html") }, ctx, "os.fs.read");
  save(id, "\ufeff<html>UTF-8 BOM</html>");
  expect((await reader.read(id, ctx)).html).toBe("\ufeff<html>UTF-8 BOM</html>");
});

it.each(["disabled", "predicate-failed", "incognito", "aborted"])("does no store lookup when %s and accepts the enabled ordinary read", async mode => {
  save();
  const stateDir = vi.fn(() => state); deps.stateDir = stateDir;
  if (mode === "disabled") deps.memoryEnabled = () => false;
  if (mode === "predicate-failed") deps.memoryEnabled = () => { throw Error("private host details"); };
  if (mode === "incognito") ctx.incognito = true;
  if (mode === "aborted") ctx.signal = AbortSignal.abort();
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow(/disabled|cancelled/);
  await expect(createAppReader(deps).list(ctx)).rejects.toThrow(/disabled|cancelled/);
  expect(stateDir).not.toHaveBeenCalled(); expect(deps.checkRead).not.toHaveBeenCalled();
  deps.memoryEnabled = () => true; ctx.incognito = false; ctx.signal = new AbortController().signal;
  expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id);
});

it("refuses an outside store and a host read denial, accepting the ordinary scoped store", async () => {
  save(); const reader = createAppReader(deps);
  deps.readRoots = () => [outside]; await expect(reader.list(ctx)).rejects.toThrow("App read refused.");
  expect(deps.checkRead).not.toHaveBeenCalled(); deps.readRoots = () => [ctx.workingDir];
  vi.mocked(deps.checkRead).mockResolvedValueOnce({} as never);
  await expect(reader.read(id, ctx)).rejects.toThrow("App read refused.");
  expect((await reader.read(id, ctx)).html).toContain("normal");
});

it.each(["manifest", "page", "hardlink"])("protects the %s input without refusing another ordinary app", async kind => {
  const directory = save(); save("another-app", "normal");
  const secret = join(root, "protected-input"); writeFileSync(secret, page);
  const target = kind === "manifest" ? join(directory, "app.json") : join(directory, "index.html");
  if (kind === "hardlink") { rmSync(target); linkSync(secret, target); deps.protectedInputs = () => [secret]; }
  else deps.protectedInputs = () => [target];
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read refused.");
  expect((await createAppReader(deps).read("another-app", ctx)).html).toBe("normal");
});

it("refuses an out-of-scope symlink and accepts a linked store resolving inside scope", async () => {
  const directory = save();
  renameSync(directory, directory + ".inside");
  symlinkSync(outside, directory, process.platform === "win32" ? "junction" : "dir");
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read refused.");
  rmSync(directory); renameSync(directory + ".inside", directory);
  const alias = join(ctx.workingDir, "state alias with spaces"); symlinkSync(state, alias, process.platform === "win32" ? "junction" : "dir");
  deps.stateDir = () => alias;
  expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id);
});
it.each(["app.json", "index.html"])("refuses a %s hard link into a protected directory before opening it, accepting an independent ordinary file", async file => {
  const directory = save(id, "inert fixture page");
  const secrets = join(state, "usage-history-write"); mkdirSync(secrets);
  const target = join(directory, file), secret = join(secrets, file);
  renameSync(target, secret); linkSync(secret, target);
  deps.protectedInputs = () => [secrets];
  vi.mocked(fileIO.open).mockClear();
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read refused.");
  expect(vi.mocked(fileIO.open).mock.calls.some(call => call[0] === target)).toBe(false);
  expect(vi.mocked(deps.checkRead).mock.calls.some(call => call[1].path === target)).toBe(false);
  rmSync(target); writeFileSync(target, readFileSync(secret));
  expect((await createAppReader(deps).read(id, ctx)).html).toBe("inert fixture page");
});

it("cancels during a host decision or final masking and accepts a fresh ordinary call", async () => {
  save(); const control = new AbortController(); ctx.signal = control.signal;
  deps.checkRead = async () => { control.abort(); return null; };
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read cancelled.");
  const second = new AbortController(); ctx.signal = second.signal; deps.checkRead = async () => null;
  deps.maskOutput = text => { second.abort(); return text; };
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read cancelled.");
  ctx.signal = new AbortController().signal; deps.maskOutput = text => text;
  expect((await createAppReader(deps).read(id, ctx)).html).toBe(page);
});

it("binds opened descriptors and rechecks scope and memory after asynchronous host checks", async () => {
  const directory = save(); const target = join(directory, "index.html"); let reads = 0;
  deps.checkRead = async (_tool, args) => {
    if (args.path === target && ++reads === 2) { renameSync(target, target + ".old"); writeFileSync(target, page); }
    return null;
  };
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read refused.");
  deps.checkRead = async () => { deps.memoryEnabled = () => false; return null; };
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App memory disabled.");
  deps.memoryEnabled = () => true; deps.checkRead = async () => { deps.readRoots = () => [outside]; return null; };
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read refused.");
  deps.readRoots = () => [ctx.workingDir]; deps.checkRead = async () => null;
  expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id);
});

it("bounds file reads and complete JSON output, marking truncated pages after masking", async () => {
  const directory = save(id, "SECRET" + "é\\\"\n".repeat(50000));
  const reader = createAppReader(deps); const result = await reader.read(id, ctx);
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(65536);
  expect(result.truncated).toBe(true); expect(result.html).toMatch(/^\[masked\]/);
  writeFileSync(join(directory, "index.html"), Buffer.alloc(APP_MAX_BYTES + 1));
  const opened = vi.mocked(fileIO.open); opened.mockClear();
  await expect(reader.read(id, ctx)).rejects.toThrow("App read refused.");
  expect(opened.mock.calls.some(call => call[0] === join(directory, "index.html"))).toBe(false);
  save(); expect((await reader.read(id, ctx)).truncated).toBe(false);
});

it("refuses inconsistent metadata and invalid UTF-8 without echoing paths or content", async () => {
  const directory = save(id, "abc"); writeFileSync(join(directory, "index.html"), Buffer.from([255]));
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow(/^App read refused\.$/);
  save(); writeFileSync(join(directory, "app.json"), "not JSON " + outside);
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow(/^App read refused\.$/);
  save(); expect((await createAppReader(deps).read(id, ctx)).html).toContain("normal");
});

it("does not combine an old manifest with a page read after the manifest changes", async () => {
  const directory = save(); let checks = 0;
  deps.checkRead = async (_tool, args) => {
    if (args.path === join(directory, "index.html") && ++checks === 3) {
      const target = join(directory, "app.json");
      writeFileSync(target, serializeAppManifest({ ...JSON.parse(readFileSync(target, "utf8")), name: "New revision" }));
    }
    return null;
  };
  await expect(createAppReader(deps).read(id, ctx)).rejects.toThrow("App read refused.");
  deps.checkRead = async () => null;
  expect((await createAppReader(deps).read(id, ctx)).app.name).toBe("New revision");
});

it("keeps list output bounded after full-field masking and accepts ordinary metadata", async () => {
  save(); const reader = createAppReader(deps);
  deps.maskOutput = text => text.includes("App di città") ? "é".repeat(70000) : text;
  const result = await reader.list(ctx);
  expect(result.apps).toEqual([]); expect(result.truncated).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(65536);
  deps.maskOutput = text => text;
  expect((await reader.list(ctx)).apps).toHaveLength(1);
});

it("bounds scanning even for ignored entries, and treats a missing normal store as empty", async () => {
  const reader = createAppReader(deps); expect((await reader.list(ctx)).apps).toEqual([]);
  const apps = join(state, "apps"); mkdirSync(apps, { recursive: true });
  for (let i = 0; i < 2001; i++) mkdirSync(join(apps, ".ignored-" + i));
  const listed = await reader.list(ctx); expect(listed.apps).toEqual([]); expect(listed.truncated).toBe(true);
  save(); expect((await reader.read(id, ctx)).app.id).toBe(id);
});

it.each(["../out", "file://remote/share", "a/b", "a:ads"])("refuses invalid ID %s before touching the host store", async bad => {
  const stateDir = vi.fn(() => state); deps.stateDir = stateDir;
  await expect(createAppReader(deps).read(bad, ctx)).rejects.toThrow("App read refused."); expect(stateDir).not.toHaveBeenCalled();
  save(); expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id);
});

it("refuses a UNC store before resolving or inspecting it", async () => {
  save(); deps.stateDir = () => "\\\\untrusted.invalid\\share";
  const native = vi.spyOn(realpathSync, "native").mockImplementation(() => { throw Error("No network lookup permitted by this test"); });
  await expect(createAppReader(deps).list(ctx)).rejects.toThrow("App read refused."); expect(deps.checkRead).not.toHaveBeenCalled();
  expect(native).not.toHaveBeenCalled(); native.mockRestore();
  deps.stateDir = () => state; expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id);
});

it.skipIf(process.platform !== "win32")("reads a real non-C drive alias and native 8.3 state spelling", async () => {
  save(); const drive = ["R:", "S:", "T:", "U:", "V:", "W:"].find(name => !existsSync(name + "\\")); expect(drive).toBeDefined();
  execFileSync("subst", [drive!, root]);
  try { deps.stateDir = () => drive! + "\\nested\\state"; expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id); }
  finally { execFileSync("subst", [drive!, "/d"]); }
  const script = join(root, "short-path.vbs"); writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
  const short = execFileSync("cscript.exe", ["//Nologo", script, state], { encoding: "utf8", windowsHide: true }).trim();
  expect(short).toContain("~"); deps.stateDir = () => short;
  expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id);
});

it("checks each list candidate once while preserving descriptor and identity checks", async () => {
  const directory = save(); await createAppReader(deps).list(ctx);
  expect(vi.mocked(deps.checkRead).mock.calls.filter(call => call[1].path === join(directory, "app.json"))).toHaveLength(1);
});
it.each(["darwin", "win32"])("compares admitted canonical paths case-insensitively on %s", async platform => {
  save(); const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!, original = realpathSync.native;
  Object.defineProperty(process, "platform", { ...descriptor, value: platform });
  const native = vi.spyOn(realpathSync, "native").mockImplementation(((path: string) => {
    const result = original(path); return String(path) === ctx.workingDir ? result.toUpperCase() : result;
  }) as typeof realpathSync.native);
  try { expect((await createAppReader(deps).read(id, ctx)).app.id).toBe(id); }
  finally { native.mockRestore(); Object.defineProperty(process, "platform", descriptor); }
});
it("rejects a locally spelled mapped UNC result before consulting read roots", async () => {
  save(); const original = realpathSync.native;
  const native = vi.spyOn(realpathSync, "native").mockImplementation(((path: string) => String(path) === join(state, "apps") ? "\\\\untrusted.invalid\\share\\apps" : original(path)) as typeof realpathSync.native);
  deps.readRoots = vi.fn(() => { throw Error("No remote roots lookup permitted"); });
  await expect(createAppReader(deps).list(ctx)).rejects.toThrow(); expect(deps.readRoots).not.toHaveBeenCalled();
  native.mockRestore(); deps.readRoots = () => [ctx.workingDir]; expect((await createAppReader(deps).list(ctx)).apps).toHaveLength(1);
});
