import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import type { ToolContext } from "../tool-registry.js";
import { trashPaths } from "../os/fs/fs-trash.js";
import { APP_MAX_BYTES } from "./app-format.js";
import { createAppWriter, APP_VERSIONS_MAX, type AppWriteDependencies } from "./app-writer.js";

vi.mock("node:crypto", async original => { const actual = await original<typeof import("node:crypto")>(); return { ...actual, randomBytes: vi.fn(actual.randomBytes) }; });
vi.mock("node:fs", async original => {
  const actual = await original<typeof import("node:fs")>();
  return { ...actual, renameSync: vi.fn(actual.renameSync), writeFileSync: vi.fn(actual.writeFileSync), fsyncSync: vi.fn(actual.fsyncSync), readSync: vi.fn(actual.readSync), unlinkSync: vi.fn(actual.unlinkSync), rmdirSync: vi.fn(actual.rmdirSync), readdirSync: vi.fn(actual.readdirSync) };
});
vi.mock("../os/fs/fs-trash.js", () => ({ trashPaths: vi.fn() }));
let root: string, state: string, ctx: ToolContext, deps: AppWriteDependencies & { lockIdentity?: () => Promise<{ host: string; bootId: string | null }> }, gate: ApprovalGate;
let decide: (request: ApprovalRequest) => Promise<{ approved: boolean }>;
const setHandler = (handler: typeof decide) => { decide = handler; };
const id = "normal-app", page = "<html>città a/b // 1/2 react/jsx-runtime https://example.test</html>";
const directory = () => join(state, "apps", id);
const html = () => fs.readFileSync(join(directory(), "index.html"), "utf8");
const manifest = () => JSON.parse(fs.readFileSync(join(directory(), "app.json"), "utf8"));
const removeAlias = (path: string) => process.platform === "win32" ? fs.rmdirSync(path) : fs.unlinkSync(path);
beforeEach(() => {
  vi.clearAllMocks();
  root = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), "apps write città ")));
  state = join(root, "project with spaces", "nested", "state"); fs.mkdirSync(state, { recursive: true });
  ctx = { workingDir: join(root, "project with spaces"), sessionId: "app-write", stepIndex: 0, signal: new AbortController().signal };
  decide = async () => ({ approved: true });
  gate = new ApprovalGate({ level: 1, emit: request => { void decide(request).then(decision => gate.resolve({ approvalId: request.approvalId, ...decision })); } });
  deps = { stateDir: () => state, memoryEnabled: () => true, readRoots: () => [ctx.workingDir], protectedInputs: () => [],
    lockIdentity: async () => ({ host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot" }), checkRead: vi.fn(async () => null), approval: { approvals: gate, approvalRequired: true } };
  vi.mocked(trashPaths).mockImplementation(async paths => { fs.renameSync(paths[0]!, join(root, "recycled")); return { ok: true }; });
});
it("keeps every target canonical and rejects a changed internal alias after approval", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  fs.renameSync(directory(), directory() + "-original");
  fs.symlinkSync(directory() + "-original", directory(), process.platform === "win32" ? "junction" : "dir");
  setHandler(async request => { expect(request.targetPaths).toContain(join(directory() + "-original", "index.html")); return { approved: true }; });
  await writer.update(id, "Normal", "canonical", ctx); expect(html()).toBe("canonical");
  setHandler(async () => { removeAlias(directory()); fs.mkdirSync(directory()); return { approved: true }; });
  await expect(writer.update(id, "Normal", "changed alias", ctx)).rejects.toThrow();
  expect(fs.readFileSync(join(directory() + "-original", "index.html"), "utf8")).toBe("canonical");
});
it("keeps revision timestamps strictly increasing for same-size writes in the same millisecond", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1796000000000);
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "aaa", ctx); const first = manifest().updatedAt;
  await writer.update(id, "Normal", "bbb", ctx); expect(manifest().updatedAt > first).toBe(true);
});
it("does not consume an unrelated filesystem turn grant and requires the canonical app decision", async () => {
  gate.turnWrites.begin(ctx.sessionId, ctx.workingDir, ctx.signal);
  expect(gate.turnWrites.grant({ sessionId: ctx.sessionId, tool: "os.fs.write", category: "fs_write_workspace", workdir: ctx.workingDir, targetPaths: [join(state, "ordinary.txt")] })).toBe(true);
  const requests: ApprovalRequest[] = []; setHandler(async request => { requests.push(request); return { approved: true }; });
  await createAppWriter(deps).create(id, "Normal", page, ctx); expect(requests).toHaveLength(1);
  expect(requests[0]!.canTurn).not.toBe(true); expect(requests[0]!.targetPaths).toContain(join(directory(), "index.html"));
});
it("refuses an escaped apps root even inside read scope and accepts an ordinary store", async () => {
  const outside = join(root, "project with spaces", "outside"); fs.mkdirSync(outside);
  fs.symlinkSync(outside, join(state, "apps"), process.platform === "win32" ? "junction" : "dir");
  await expect(createAppWriter(deps).create(id, "Normal", page, ctx)).rejects.toThrow(); expect(fs.readdirSync(outside)).toEqual([]);
  removeAlias(join(state, "apps")); await createAppWriter(deps).create(id, "Normal", page, ctx); expect(html()).toBe(page);
});
it("refuses a protected future page before creating its app and accepts the independent ordinary app", async () => {
  deps.protectedInputs = () => [join(directory(), "index.html")];
  await expect(createAppWriter(deps).create(id, "Normal", page, ctx)).rejects.toThrow(); expect(fs.existsSync(directory())).toBe(false);
  await createAppWriter(deps).create("ordinary", "Normal", page, ctx); expect(fs.existsSync(join(state, "apps", "ordinary"))).toBe(true);
});
it("refuses unknown children and linked versions without recycling or replacing them", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  fs.writeFileSync(join(directory(), "extra"), "protected");
  await expect(writer.delete(id, ctx)).rejects.toThrow(); fs.unlinkSync(join(directory(), "extra"));
  const changed = await writer.update(id, "Normal", "new", ctx);
  const version = join(directory(), "versions", changed.previousVersion + ".json"); fs.linkSync(version, join(root, "linked-version"));
  await expect(writer.restore(id, changed.previousVersion, ctx)).rejects.toThrow(); expect(html()).toBe("new");
  fs.unlinkSync(join(root, "linked-version")); await writer.restore(id, changed.previousVersion, ctx); expect(html()).toBe(page);
});
it("keeps the complete old page visible until fsync and rename and cancels before publication", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
  vi.mocked(fs.fsyncSync).mockImplementationOnce(fd => { expect(html()).toBe(page); actual.fsyncSync(fd); deps.memoryEnabled = () => false; });
  await expect(writer.update(id, "Normal", "new", ctx)).rejects.toThrow(); expect(html()).toBe(page);
  deps.memoryEnabled = () => true;
  const abort = new AbortController(); ctx.signal = abort.signal;
  vi.mocked(fs.fsyncSync).mockImplementationOnce(fd => { expect(html()).toBe(page); actual.fsyncSync(fd); abort.abort(); });
  await expect(writer.update(id, "Normal", "cancelled", ctx)).rejects.toThrow(); expect(html()).toBe(page);
  ctx.signal = new AbortController().signal;
  await writer.update(id, "Normal", "normal", ctx); expect(html()).toBe("normal");
});
it("refuses remote UNC input before native resolution and supports the ordinary local path", async () => {
  deps.stateDir = () => "\\\\untrusted.invalid\\share";
  const native = vi.spyOn(fs.realpathSync, "native").mockImplementation(() => { throw Error("No network lookup"); });
  await expect(createAppWriter(deps).create(id, "Normal", page, ctx)).rejects.toThrow(); expect(native).not.toHaveBeenCalled();
  native.mockRestore(); deps.stateDir = () => state; await createAppWriter(deps).create(id, "Normal", page, ctx); expect(html()).toBe(page);
});
it.skipIf(process.platform !== "win32")("writes through a real non-C drive and native 8.3 state spelling", async () => {
  const drive = ["S:", "U:", "W:"].find(name => !fs.existsSync(name + "\\")); expect(drive).toBeDefined();
  execFileSync("subst", [drive!, root]);
  try { deps.stateDir = () => drive! + "\\project with spaces\\nested\\state"; await createAppWriter(deps).create(id, "Normal", page, ctx); expect(html()).toBe(page); }
  finally { execFileSync("subst", [drive!, "/d"]); }
  const script = join(root, "short-path.vbs"); fs.writeFileSync(script, 'WScript.Echo CreateObject("Scripting.FileSystemObject").GetFolder(WScript.Arguments(0)).ShortPath');
  const short = execFileSync("cscript.exe", ["//Nologo", script, state], { encoding: "utf8", windowsHide: true }).trim(); expect(short).toContain("~");
  deps.stateDir = () => short; await createAppWriter(deps).update(id, "Normal", "8.3", ctx); expect(html()).toBe("8.3");
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

it("accepts normal create, update, approved restore and recycle, keeping HTML inert", async () => {
  const writer = createAppWriter(deps), requests: string[] = [];
  setHandler(async request => { requests.push(request.tool); return { approved: true }; });
  await writer.create(id, "Città 普通", page, ctx); expect(html()).toBe(page);
  const changed = await writer.update(id, "Città nuova", "<script>globalThis.APP_WRITE_EXECUTED=true</script>", ctx);
  expect(manifest().bytes).toBe(Buffer.byteLength(html()));
  await writer.restore(id, changed.previousVersion!, ctx); expect(html()).toBe(page);
  expect((globalThis as Record<string, unknown>).APP_WRITE_EXECUTED).toBeUndefined();
  await writer.delete(id, ctx); expect(fs.existsSync(directory())).toBe(false);
  expect(fs.readFileSync(join(root, "recycled", "index.html"), "utf8")).toBe(page);
  expect(requests).toEqual(["app.create", "app.update", "app.restore", "app.delete"]);
  expect(fs.fsyncSync).toHaveBeenCalled();
});
it.each(["disabled", "incognito", "unknown", "cancelled"])("does no store lookup when %s and accepts an ordinary enabled create", async mode => {
  deps.stateDir = vi.fn(() => state);
  if (mode === "disabled") deps.memoryEnabled = () => false;
  if (mode === "unknown") deps.memoryEnabled = () => { throw Error("private"); };
  if (mode === "incognito") ctx.incognito = true;
  if (mode === "cancelled") ctx.signal = AbortSignal.abort();
  await expect(createAppWriter(deps).create(id, "Normal", page, ctx)).rejects.toThrow();
  expect(deps.stateDir).not.toHaveBeenCalled(); expect(fs.existsSync(join(state, "apps"))).toBe(false);
  deps.memoryEnabled = () => true; ctx.incognito = false; ctx.signal = new AbortController().signal;
  await createAppWriter(deps).create(id, "Normal", page, ctx); expect(html()).toBe(page);
});
it.each(["create", "update", "restore", "delete"] as const)("keeps the store unchanged after a denied %s", async action => {
  const writer = createAppWriter(deps); let previous = "";
  if (action !== "create") { await writer.create(id, "Normal", page, ctx); previous = (await writer.update(id, "Normal", "updated", ctx)).previousVersion!; }
  setHandler(async () => ({ approved: false }));
  const before = fs.existsSync(directory()) ? html() : undefined;
  const run = action === "create" ? writer.create(id, "Normal", page, ctx) : action === "update" ? writer.update(id, "Normal", "denied", ctx) : action === "restore" ? writer.restore(id, previous, ctx) : writer.delete(id, ctx);
  await expect(run).rejects.toThrow();
  expect(fs.existsSync(directory()) ? html() : undefined).toBe(before); expect(trashPaths).not.toHaveBeenCalled();
});
it("serializes concurrent writers across independent factories with no mixed or partial page", async () => {
  await createAppWriter(deps).create(id, "Normal", page, ctx);
  const results = await Promise.allSettled([createAppWriter(deps).update(id, "A", "A".repeat(20000), ctx), createAppWriter(deps).update(id, "B", "B".repeat(30000), ctx)]);
  expect(results.some(result => result.status === "fulfilled")).toBe(true);
  expect(["A".repeat(20000), "B".repeat(30000)]).toContain(html()); expect(manifest().bytes).toBe(Buffer.byteLength(html()));
});
it.each(["rename", "manifest-rename", "full-disk"])("preserves the previous revision on %s and accepts a subsequent update", async failure => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
  const originalRename = actual.renameSync, originalWrite = actual.writeFileSync;
  if (failure === "full-disk") vi.mocked(fs.writeFileSync).mockImplementationOnce(() => { throw Object.assign(Error("full"), { code: "ENOSPC" }); });
  else vi.mocked(fs.renameSync).mockImplementation((from, to) => {
    if (String(to).endsWith(failure === "rename" ? "index.html" : "app.json")) { vi.mocked(fs.renameSync).mockImplementation(originalRename); throw Error("rename failed"); }
    return originalRename(from, to);
  });
  await expect(writer.update(id, "Changed", "new page", ctx)).rejects.toThrow();
  expect(html()).toBe(page); expect(manifest().bytes).toBe(Buffer.byteLength(page));
  expect(fs.readdirSync(directory()).filter(name => name.startsWith(".app-"))).toEqual([]);
  vi.mocked(fs.writeFileSync).mockImplementation(originalWrite);
  await writer.update(id, "Normal", "normal again", ctx); expect(html()).toBe("normal again");
});
it("cancels during approval without publishing and accepts the next ordinary call", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  const abort = new AbortController(); ctx.signal = abort.signal;
  setHandler(async () => { abort.abort(); return { approved: true }; });
  await expect(writer.delete(id, ctx)).rejects.toThrow(); expect(html()).toBe(page); expect(trashPaths).not.toHaveBeenCalled();
  ctx.signal = new AbortController().signal; setHandler(async () => ({ approved: true }));
  await writer.delete(id, ctx); expect(fs.existsSync(directory())).toBe(false);
});
it("never falls back to permanent deletion when recycling fails or is interrupted", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  vi.mocked(trashPaths).mockResolvedValueOnce({ ok: false, index: 0, message: "unavailable" });
  await expect(writer.delete(id, ctx)).rejects.toThrow(); expect(html()).toBe(page);
  await writer.delete(id, ctx); expect(fs.existsSync(directory())).toBe(false);
});
it("bounds retained versions and refuses oversized content before approval or store creation", async () => {
  const writer = createAppWriter(deps), approve = vi.fn(async () => ({ approved: true })); setHandler(approve);
  await expect(writer.create(id, "Normal", "x".repeat(APP_MAX_BYTES + 1), ctx)).rejects.toThrow();
  expect(approve).not.toHaveBeenCalled(); expect(fs.existsSync(join(state, "apps"))).toBe(false);
  await writer.create(id, "Normal", page, ctx);
  for (let n = 0; n < APP_VERSIONS_MAX + 3; n++) await writer.update(id, "Normal", String(n), ctx);
  expect(fs.readdirSync(join(directory(), "versions"))).toHaveLength(APP_VERSIONS_MAX);
});
it.each(["scope", "input", "hardlink", "secret", "read-check"])("refuses %s before mutation and accepts another normal app", async kind => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  if (kind === "scope") deps.readRoots = () => [join(root, "outside")];
  if (kind === "input") deps.protectedInputs = () => [directory()];
  if (kind === "hardlink") fs.linkSync(join(directory(), "index.html"), join(root, "alias"));
  if (kind === "secret") { fs.mkdirSync(join(state, "usage-history-write")); deps.protectedInputs = () => [join(state, "usage-history-write")]; fs.linkSync(join(directory(), "index.html"), join(state, "usage-history-write", "secret")); }
  if (kind === "read-check") deps.checkRead = async () => ({} as never);
  await expect(writer.update(id, "Normal", "forbidden", ctx)).rejects.toThrow(); expect(html()).toBe(page);
  deps.readRoots = () => [ctx.workingDir]; deps.protectedInputs = () => []; deps.checkRead = async () => null;
  await writer.create("another-app", "Normal", page, ctx); expect(fs.existsSync(join(state, "apps", "another-app"))).toBe(true);
});
it("rejects a directory redirected outside apps during approval and accepts an internal directory alias", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", page, ctx);
  const outside = join(root, "outside"); fs.mkdirSync(outside); fs.writeFileSync(join(outside, "index.html"), "outside");
  setHandler(async () => { fs.renameSync(directory(), directory() + "-original"); fs.symlinkSync(outside, directory(), process.platform === "win32" ? "junction" : "dir"); return { approved: true }; });
  await expect(writer.update(id, "Normal", "escape", ctx)).rejects.toThrow(); expect(fs.readFileSync(join(outside, "index.html"), "utf8")).toBe("outside");
  removeAlias(directory()); fs.symlinkSync(directory() + "-original", directory(), process.platform === "win32" ? "junction" : "dir");
  setHandler(async () => ({ approved: true })); await writer.update(id, "Normal", "inside", ctx); expect(html()).toBe("inside");
});

it("recovers an empty legacy lock and owned temporary files before another update or delete", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "old", ctx);
  const lock = join(state, "apps", `.app-lock-${id}`), tmp = join(directory(), `.app-${"a".repeat(32)}.tmp`);
  fs.mkdirSync(lock); fs.writeFileSync(tmp, "inert abandoned bytes");
  const requests: ApprovalRequest[] = []; setHandler(async r => { requests.push(r); return { approved: true }; });
  await createAppWriter(deps).update(id, "Normal", "new", ctx);
  expect(html()).toBe("new"); expect(fs.existsSync(tmp)).toBe(false); expect(fs.existsSync(lock)).toBe(false);
  expect(requests.some(r => r.tool === "app.recover" && r.oneShot)).toBe(true);
  fs.mkdirSync(lock); await writer.delete(id, ctx); expect(fs.existsSync(directory())).toBe(false);
});
it("rolls back a torn page/manifest pair from the dead owner's pinned recovery bundle", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "old page", ctx);
  const current = { raw: fs.readFileSync(join(directory(), "app.json"), "utf8"), html: html() };
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock);
  fs.writeFileSync(join(lock, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12345, current }));
  fs.writeFileSync(join(directory(), "index.html"), "torn publication with another size");
  const options = { ...deps, lockOwnerState: () => "dead" as const };
  setHandler(async r => { if (r.tool === "app.update") { expect(html()).toBe("old page"); expect(manifest().bytes).toBe(8); } return { approved: true }; });
  await createAppWriter(options).update(id, "Normal", "final page", ctx); expect(html()).toBe("final page");
});
it("retains live or uncertain locks, and accepts an ordinary update after their owner releases them", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "old", ctx);
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock);
  fs.writeFileSync(join(lock, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12345, current: null }));
  setHandler(async r => ({approved:r.tool!=="app.recover"}));
  for (const status of ["alive", "unknown"] as const) await expect(createAppWriter({ ...deps, lockOwnerState: () => status }).update(id, "Normal", "new", ctx)).rejects.toThrow();
  expect(html()).toBe("old"); fs.unlinkSync(join(lock, "owner.json")); fs.rmdirSync(lock);
  await writer.update(id, "Normal", "new", ctx); expect(html()).toBe("new");
});
it("refuses symlink recovery artifacts without touching their outside target, accepting ordinary artifacts", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "old", ctx);
  const outside = join(root, "outside"); fs.mkdirSync(outside); fs.writeFileSync(join(outside, "keep"), "ordinary");
  const tmp = join(directory(), `.app-${"b".repeat(32)}.tmp`); fs.symlinkSync(outside, tmp, process.platform === "win32" ? "junction" : "dir");
  await expect(writer.update(id, "Normal", "new", ctx)).rejects.toThrow(); expect(fs.readFileSync(join(outside, "keep"), "utf8")).toBe("ordinary");
  removeAlias(tmp); fs.writeFileSync(tmp, "ordinary abandoned bytes"); await writer.update(id, "Normal", "new", ctx); expect(html()).toBe("new");
});
it("orders retained versions by saved revision timestamps even when every mtime is identical", async () => {
  let counter = 240; vi.mocked(randomBytes).mockImplementation(((size: number) => Buffer.alloc(size, counter--)) as never);
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v0", ctx);
  const tokens: string[] = []; for (let i = 1; i <= 7; i++) {
    const r = await writer.update(id, "Normal", `v${i}`, ctx); tokens.push(r.previousVersion!);
    for (const name of fs.readdirSync(join(directory(), "versions"))) fs.utimesSync(join(directory(), "versions", name), 100, 100);
  }
  const kept = fs.readdirSync(join(directory(), "versions"));
  expect(new Set(kept)).toEqual(new Set(tokens.slice(-3).map(t => t + ".json")));
  expect(kept.map(n => JSON.parse(fs.readFileSync(join(directory(), "versions", n), "utf8")).sequence).sort()).toEqual([5, 6, 7]);
});

it("keeps recovery Deny binding with smart approval enabled and a low reviewer", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "old", ctx);
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock);
  const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert fixture" }));
  gate.setRiskReviewer({ enabled: () => true, review });
  const requests: ApprovalRequest[] = []; setHandler(async r => { requests.push(r); return { approved: false }; });
  await expect(writer.update(id, "Normal", "new", ctx)).rejects.toThrow();
  expect(requests).toHaveLength(1); expect(requests[0]).toMatchObject({ tool: "app.recover", oneShot: true });
  setHandler(async r => { requests.push(r); return { approved: true }; });
  await expect(writer.update(id, "Normal", "new", ctx)).rejects.toThrow();
  expect(requests).toHaveLength(1); expect(review).not.toHaveBeenCalled(); expect(html()).toBe("old"); expect(fs.existsSync(lock)).toBe(true);
});
it("recovers an older empty-lock crash from the newest saved revision without mtime", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "before", ctx); await writer.update(id, "Normal", "committed", ctx);
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock); fs.writeFileSync(join(directory(), "index.html"), "torn bytes");
  setHandler(async r => { if (r.tool === "app.update") expect(html()).toBe("before"); return { approved: true }; });
  await writer.update(id, "Normal", "recovered", ctx); expect(html()).toBe("recovered");
});


it("preserves v2 committed during legacy staging recovery, including its retained bundle", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx); await writer.update(id, "Normal", "v2-committed", ctx);
  fs.mkdirSync(join(state, "apps", `.app-lock-${id}`)); fs.writeFileSync(join(directory(), `.app-${"c".repeat(32)}.tmp`), "inert staging");
  const previews: string[] = []; setHandler(async r => { previews.push(r.preview ?? ""); return { approved: true }; });
  await writer.update(id, "Normal", "v3", ctx);
  const versions = fs.readdirSync(join(directory(), "versions")).map(n => JSON.parse(fs.readFileSync(join(directory(), "versions", n), "utf8")).html);
  expect(versions).toContain("v2-committed"); expect(previews.join("\n")).toContain("Keep current version");
});
it("keeps an intact current pair with an empty lock and restores only a truly broken manifest", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx); await writer.update(id, "Normal", "v2-committed", ctx);
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock);
  const seen: string[] = []; setHandler(async r => { if (r.tool === "app.update") seen.push(html()); return { approved: true }; });
  await writer.update(id, "Normal", "v3", ctx); expect(seen).toEqual(["v2-committed"]);
  fs.mkdirSync(lock); fs.writeFileSync(join(directory(), "app.json"), '{"truncated":');
  const preview: string[] = []; setHandler(async r => { if (r.tool === "app.recover") preview.push(r.preview ?? ""); if (r.tool === "app.update") seen.push(html()); return { approved: true }; });
  await writer.update(id, "Normal", "v4", ctx); expect(html()).toBe("v4"); expect(seen.at(-1)).toBe("v2-committed"); expect(preview.join("\n")).toContain("current pair is damaged");
});
it("publishes a complete fsynced owner record together with the lock", async () => {
  const rename = vi.mocked(fs.renameSync), real = rename.getMockImplementation()!; let published = 0;
  rename.mockImplementation((from, to) => { if (String(to).endsWith(`.app-lock-${id}`)) {
    expect(JSON.parse(fs.readFileSync(join(String(from), "owner.json"), "utf8"))).toMatchObject({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, current: null });
    expect(fs.fsyncSync).toHaveBeenCalled(); published++;
  } return real(from, to); });
  try { await createAppWriter(deps).create(id, "Normal", "v1", ctx); expect(published).toBe(1); } finally { rename.mockImplementation(real); }
});
it("keeps interrupted-create provenance after update refusal so delete can recover it", async () => {
  fs.mkdirSync(directory(), { recursive: true }); fs.writeFileSync(join(directory(), "index.html"), "partial inert create");
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock); fs.writeFileSync(join(lock, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12345, current: null }));
  const writer = createAppWriter({ ...deps, lockOwnerState: () => "dead" });
  await expect(writer.update(id, "Normal", "next", ctx)).rejects.toThrow(); expect(fs.existsSync(lock)).toBe(true);
  await writer.delete(id, ctx); expect(fs.existsSync(directory())).toBe(false); expect(fs.existsSync(lock)).toBe(false);
});


it("restores a genuinely truncated legacy manifest with an exact recovery preview", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx); await writer.update(id, "Normal", "v2-committed", ctx);
  fs.mkdirSync(join(state, "apps", `.app-lock-${id}`)); fs.writeFileSync(join(directory(), "app.json"), '{"truncated":');
  const previews: string[] = [], seen: string[] = []; setHandler(async r => { if (r.tool === "app.recover") previews.push(r.preview ?? ""); if (r.tool === "app.update") seen.push(html()); return { approved: true }; });
  await writer.update(id, "Normal", "v3", ctx); expect(seen).toEqual(["v1"]); expect(previews.join("\n")).toContain("current pair is damaged");
});


it.each(["EACCES", "EIO"])("never overwrites a valid pair when recovery reads fail with %s", async code => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx); await writer.update(id, "Normal", "v2-committed", ctx);
  fs.mkdirSync(join(state, "apps", `.app-lock-${id}`));
  const raw = fs.readFileSync(join(directory(), "app.json"), "utf8"), requests: ApprovalRequest[] = [];
  const error = Object.assign(Error(`open ${root}/protected-secret`), { code, path: join(root, "protected-secret"), syscall: "open" }); vi.mocked(fs.readSync).mockImplementationOnce(() => { throw error; });
  setHandler(async r => { requests.push(r); return { approved: true }; });
  const failure = await writer.update(id, "Normal", "v3", ctx).catch(error => error);
  expect(failure).toMatchObject({ message: `App mutation refused. (${code})`, code });
  expect(failure).not.toBe(error); expect(failure.message).not.toContain(root); expect(failure).not.toHaveProperty("path"); expect(failure).not.toHaveProperty("cause");
  expect(html()).toBe("v2-committed"); expect(fs.readFileSync(join(directory(), "app.json"), "utf8")).toBe(raw); expect(requests).toEqual([]);
});
it.each(["create", "delete"] as const)("recycles a damaged pair without history before %s, preserving both original files", async action => {
  fs.mkdirSync(directory(), { recursive: true }); fs.writeFileSync(join(directory(), "app.json"), '{"broken":'); fs.writeFileSync(join(directory(), "index.html"), "inert damaged app");
  fs.mkdirSync(join(state, "apps", `.app-lock-${id}`));
  const writer = createAppWriter(deps);
  if (action === "create") await writer.create(id, "Normal", "new app", ctx); else await writer.delete(id, ctx);
  expect(fs.readFileSync(join(root, "recycled", "app.json"), "utf8")).toBe('{"broken":');
  expect(fs.readFileSync(join(root, "recycled", "index.html"), "utf8")).toBe("inert damaged app");
});
it("retains owner identity until temporary cleanup finishes, including an I/O failure", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const unlink = vi.mocked(fs.unlinkSync), real = unlink.getMockImplementation()!;
  const lock = join(state, "apps", `.app-lock-${id}`); let checked = false;
  unlink.mockImplementation(path => { if (/\.app-[a-f0-9]{32}\.tmp$/.test(String(path))) {
    checked = true; expect(fs.existsSync(join(lock, "owner.json"))).toBe(true);
    throw Object.assign(Error("inert cleanup I/O"), { code: "EIO" });
  } return real(path); });
  try { await expect(writer.update(id, "Normal", "v2", ctx)).rejects.toThrow(); expect(checked).toBe(true); expect(fs.existsSync(join(lock, "owner.json"))).toBe(true); }
  finally { unlink.mockImplementation(real); }
});
it("cleans only its own dead lock stages while preserving live, unrelated and symlink stages", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const apps = join(state, "apps"), stage = join(apps, `.app-lock-stage.${id}.${"a".repeat(32)}`);
  fs.mkdirSync(stage); fs.writeFileSync(join(stage, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12345, current: null }));
  const live = join(apps, `.app-lock-stage.${id}.${"b".repeat(32)}`); fs.mkdirSync(live);
  fs.writeFileSync(join(live, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12346, current: null }));
  const unrelated = join(apps, `.app-lock-stage.other-app.${"c".repeat(32)}`); fs.mkdirSync(unrelated); fs.writeFileSync(join(unrelated, "keep"), "inert");
  const outside = join(root, "outside-stage"); fs.mkdirSync(outside); fs.writeFileSync(join(outside, "keep"), "ordinary");
  const alias = join(apps, `.app-lock-stage.${id}.${"d".repeat(32)}`); fs.symlinkSync(outside, alias, process.platform === "win32" ? "junction" : "dir");
  const empty = join(apps, `.app-lock-stage.${id}.${"e".repeat(32)}`); fs.mkdirSync(empty);
  await createAppWriter({ ...deps, lockOwnerState: pid => pid === 12345 ? "dead" : "alive" }).update(id, "Normal", "v2", ctx);
  expect(fs.existsSync(stage)).toBe(false); expect(fs.existsSync(empty)).toBe(false); expect(fs.existsSync(live)).toBe(true); expect(fs.existsSync(unrelated)).toBe(true);
  expect(fs.readFileSync(join(outside, "keep"), "utf8")).toBe("ordinary"); expect(html()).toBe("v2");
});
it("does not consume low smart approval for lock-stage cleanup after Deny", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const stage = join(state, "apps", `.app-lock-stage.${id}.${"f".repeat(32)}`); fs.mkdirSync(stage);
  const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert fixture" })); gate.setRiskReviewer({ enabled: () => true, review });
  const requests: ApprovalRequest[] = []; setHandler(async r => { requests.push(r); return { approved: false }; });
  await expect(writer.update(id, "Normal", "v2", ctx)).rejects.toThrow(); expect(fs.existsSync(stage)).toBe(true); expect(html()).toBe("v1");
  expect(requests).toHaveLength(1); expect(requests[0]?.oneShot).toBe(true); expect(review).not.toHaveBeenCalled();
});
it("reuses a saved content hash after recovery without expiring the oldest full-history version", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v0", ctx);
  for (const value of ["v1", "v2", "v3"]) await writer.update(id, "Normal", value, ctx);
  const versions = join(directory(), "versions"), before = fs.readdirSync(versions).sort();
  const old = before.find(n => JSON.parse(fs.readFileSync(join(versions, n), "utf8")).html === "v0")!;
  fs.mkdirSync(join(state, "apps", `.app-lock-${id}`)); fs.writeFileSync(join(directory(), "app.json"), '{"broken":');
  const result = await writer.update(id, "Normal", "v4", ctx);
  expect(fs.readdirSync(versions).sort()).toEqual(before); expect(fs.existsSync(join(versions, old))).toBe(true);
  expect(before).toContain(result.previousVersion + ".json"); expect(html()).toBe("v4");
});


it("keeps a replacement lock intact if Trash completes after the recovery identity changes", async () => {
  fs.mkdirSync(directory(), { recursive: true }); fs.writeFileSync(join(directory(), "app.json"), '{"broken":'); fs.writeFileSync(join(directory(), "index.html"), "inert");
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock);
  vi.mocked(trashPaths).mockImplementation(async paths => { fs.renameSync(paths[0]!, join(root, "recycled")); fs.renameSync(lock, lock + "-old"); fs.mkdirSync(lock); return { ok: true }; });
  await expect(createAppWriter(deps).delete(id, ctx)).rejects.toThrow();
  expect(fs.existsSync(lock)).toBe(true); expect(fs.readFileSync(join(root, "recycled", "index.html"), "utf8")).toBe("inert");
});


it.each([false, true])("preserves another app's colliding active lock (owner=%s)", async hasOwner => {
  const writer = createAppWriter({ ...deps, lockOwnerState: () => "dead" });
  const otherId = `stage-${id}-${"a".repeat(32)}`, apps = join(state, "apps");
  await writer.create(id, "Normal", "v1", ctx); await writer.create(otherId, "Other", "other bytes", ctx);
  const lock = join(apps, `.app-lock-${otherId}`); fs.mkdirSync(lock);
  if (hasOwner) fs.writeFileSync(join(lock, "owner.json"), JSON.stringify({ version: 1, appId: otherId, pid: 12345, current: null }));
  fs.writeFileSync(join(apps, otherId, "app.json"), '{"broken":');
  const previews: string[] = []; setHandler(async r => { if (r.tool === "app.recover") previews.push(r.preview ?? ""); return { approved: true }; });
  await writer.update(id, "Normal", "v2", ctx);
  expect(fs.existsSync(lock)).toBe(true); expect(fs.existsSync(join(lock, "owner.json"))).toBe(hasOwner);
  expect(previews).toEqual([]); expect(html()).toBe("v2");
});
it("keeps legacy names that are an existing app lock even if their owner claims this app", async () => {
  const writer = createAppWriter({ ...deps, lockOwnerState: () => "dead" }); await writer.create(id, "Normal", "v1", ctx);
  const stage = join(state, "apps", `.app-lock-stage-${id}-${"b".repeat(32)}`); fs.mkdirSync(stage);
  fs.mkdirSync(join(state, "apps", `stage-${id}-${"b".repeat(32)}`));
  fs.writeFileSync(join(stage, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12345, current: null }));
  await writer.update(id, "Normal", "v2", ctx); expect(fs.existsSync(stage)).toBe(true);
});
it("cleans approved empty legacy stages and owned dead stages while retaining foreign owners", async () => {
  const longId = "n".repeat(40), writer = createAppWriter({ ...deps, lockOwnerState: () => "dead" });
  await writer.create(longId, "Normal", "v1", ctx);
  const apps = join(state, "apps"), empty = join(apps, `.app-lock-stage-${longId}-${"a".repeat(32)}`), owned = join(apps, `.app-lock-stage-${longId}-${"b".repeat(32)}`), foreign = join(apps, `.app-lock-stage-${longId}-${"c".repeat(32)}`);
  for (const stage of [empty, owned, foreign]) fs.mkdirSync(stage);
  fs.writeFileSync(join(owned, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: longId, pid: 12345, current: null }));
  fs.writeFileSync(join(foreign, "owner.json"), JSON.stringify({ version: 1, appId: "another-app", pid: 12345, current: null }));
  await writer.update(longId, "Normal", "v2", ctx);
  expect(fs.existsSync(empty)).toBe(false); expect(fs.existsSync(owned)).toBe(false); expect(fs.existsSync(foreign)).toBe(true);
});
it("publishes a stage name outside the app-id alphabet and previews exact cleanup names", async () => {
  const writer = createAppWriter({ ...deps, lockOwnerState: () => "dead" }); await writer.create(id, "Normal", "v1", ctx);
  const name = `.app-lock-stage.${id}.${"a".repeat(32)}`, stage = join(state, "apps", name); fs.mkdirSync(stage);
  fs.writeFileSync(join(stage, "owner.json"), JSON.stringify({ version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12345, current: null }));
  const previews: string[] = []; setHandler(async r => { if (r.tool === "app.recover") previews.push(r.preview ?? ""); return { approved: true }; });
  await writer.update(id, "Normal", "v2", ctx);
  expect(previews).toHaveLength(1); expect(previews[0]).toContain(name); expect(fs.existsSync(stage)).toBe(false);
  const published = vi.mocked(fs.renameSync).mock.calls.filter(c => String(c[1]).endsWith(`.app-lock-${id}`));
  expect(published.length).toBeGreaterThan(0); for (const call of published) expect(String(call[0])).toMatch(/\.app-lock-stage\.normal-app\.[a-f0-9]{32}$/);
});
it("retains an unreadable stage, signals its errno without paths and still updates normally", async () => {
  const longId = "n".repeat(40), writer = createAppWriter(deps); await writer.create(longId, "Normal", "v1", ctx);
  const stage = join(state, "apps", `.app-lock-stage-${longId}-${"a".repeat(32)}`); fs.mkdirSync(stage);
  const read = vi.mocked(fs.readdirSync), real = read.getMockImplementation()!;
  read.mockImplementation(((path: unknown, options: unknown) => {
    if (String(path) === stage) throw Object.assign(Error(`denied ${stage}`), { code: "EACCES", path: stage });
    return real(path as never, options as never);
  }) as never);
  try {
    const result = await writer.update(longId, "Normal", "v2", ctx);
    expect(result).toHaveProperty("recoveryWarnings");
    const warnings = (result as unknown as { recoveryWarnings: string[] }).recoveryWarnings.join("\n");
    expect(warnings).toContain("EACCES"); expect(warnings).not.toContain(state); expect(fs.existsSync(stage)).toBe(true);
    expect(fs.readFileSync(join(state, "apps", longId, "index.html"), "utf8")).toBe("v2");
  } finally { read.mockImplementation(real); }
});
it("bounds stage cleanup to 32 without refusing the app's ordinary update", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const apps = join(state, "apps"), stages = Array.from({ length: 34 }, (_, n) => join(apps, `.app-lock-stage.${id}.${n.toString(16).padStart(32, "0")}`));
  for (const stage of stages) fs.mkdirSync(stage);
  const previews: string[] = []; setHandler(async r => { if (r.tool === "app.recover") previews.push(r.preview ?? ""); return { approved: true }; });
  const result = await writer.update(id, "Normal", "v2", ctx);
  expect(stages.filter(p => fs.existsSync(p))).toHaveLength(2); expect(result).toHaveProperty("recoveryWarnings"); expect(html()).toBe("v2");
  for (const stage of stages.filter(p => !fs.existsSync(p))) expect(previews[0]).toContain(stage.split(/[\\/]/).pop());
});
it("reports recycled false when interrupted-create recovery finds no app directory", async () => {
  fs.mkdirSync(join(state, "apps")); fs.mkdirSync(join(state, "apps", `.app-lock-${id}`));
  const result = await createAppWriter(deps).delete(id, ctx);
  expect(result).toEqual({ id, recycled: false }); expect(trashPaths).not.toHaveBeenCalled();
});

it.each(["foreign-host", "old-boot", "unknown-boot"])("does not classify a %s lock using only the local PID", async kind => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "valid-current", ctx);
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock);
  const owner = { version: 2, appId: id, pid: process.pid, host: kind === "foreign-host" ? "another-host/22222222222222222222222222222222" : "fixture-host/11111111111111111111111111111111",
    bootId: kind === "old-boot" ? "previous-boot" : kind === "unknown-boot" ? null : "fixture-boot", current: null };
  const bytes = JSON.stringify(owner); fs.writeFileSync(join(lock, "owner.json"), bytes);
  deps.lockOwnerState = vi.fn(() => "alive" as const);
  if (kind === "old-boot") {
    await writer.update(id, "After reboot", "accepted", ctx); expect(html()).toBe("accepted");
  } else {
    setHandler(async r => ({ approved: r.tool !== "app.recover" }));
    await expect(writer.update(id, "Refused", "bad", ctx)).rejects.toThrow();
    expect(fs.readFileSync(join(lock, "owner.json"), "utf8")).toBe(bytes); expect(html()).toBe("valid-current");
    fs.unlinkSync(join(lock, "owner.json")); fs.rmdirSync(lock);
    await writer.update(id, "Normal", "accepted", ctx); expect(html()).toBe("accepted");
  }
  expect(deps.lockOwnerState).not.toHaveBeenCalled();
});

it("retains a legacy owner stage without consulting a local PID", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const stage = join(state, "apps", `.app-lock-stage.${id}.${"a".repeat(32)}`); fs.mkdirSync(stage);
  const raw = JSON.stringify({ version: 1, appId: id, pid: process.pid, current: null }); fs.writeFileSync(join(stage, "owner.json"), raw);
  deps.lockOwnerState = vi.fn(() => "dead" as const);
  await writer.update(id, "Normal", "accepted", ctx);
  expect(fs.readFileSync(join(stage, "owner.json"), "utf8")).toBe(raw); expect(deps.lockOwnerState).not.toHaveBeenCalled(); expect(html()).toBe("accepted");
});
it("requires one-shot human recovery for a legacy active owner and preserves its valid pair", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "valid-current", ctx);
  const lock = join(state, "apps", `.app-lock-${id}`); fs.mkdirSync(lock);
  fs.writeFileSync(join(lock, "owner.json"), JSON.stringify({ version: 1, appId: id, pid: process.pid, current: null }));
  deps.lockOwnerState = vi.fn(() => "alive" as const); const seen: ApprovalRequest[] = [];
  setHandler(async r => { seen.push(r); if(r.tool === "app.update") expect(html()).toBe("valid-current"); return { approved: true }; });
  await writer.update(id, "Normal", "accepted", ctx);
  expect(seen.some(r => r.tool === "app.recover" && r.oneShot)).toBe(true); expect(deps.lockOwnerState).not.toHaveBeenCalled();
});

it.each(["foreign-host", "unknown-boot"])("retains a %s stage without local PID inference and accepts ordinary updates", async kind => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const stage = join(state, "apps", `.app-lock-stage.${id}.${"a".repeat(32)}`); fs.mkdirSync(stage);
  const raw = JSON.stringify({ version: 2, appId: id, pid: process.pid, host: kind === "foreign-host" ? "another-host/22222222222222222222222222222222" : "fixture-host/11111111111111111111111111111111", bootId: kind === "unknown-boot" ? null : "fixture-boot", current: null });
  fs.writeFileSync(join(stage, "owner.json"), raw); deps.lockOwnerState = vi.fn(() => "dead" as const);
  await writer.update(id, "Normal", "accepted", ctx); expect(fs.readFileSync(join(stage, "owner.json"), "utf8")).toBe(raw); expect(deps.lockOwnerState).not.toHaveBeenCalled(); expect(html()).toBe("accepted");
});

it.each(["null-identity","foreign-machine"])("review correction offers human recovery for %s without guessing PID death", async kind => {
  if(kind==="null-identity") deps.lockIdentity=async()=>({host:"fixture-host/11111111111111111111111111111111",bootId:null});
  const writer=createAppWriter(deps); await writer.create(id,"Normal","intact",ctx);
  const lock=join(state,"apps",`.app-lock-${id}`); fs.mkdirSync(lock);
  const owner=JSON.stringify({version:2,appId:id,pid:12345,host:kind==="foreign-machine"?"other/22222222222222222222222222222222":"fixture-host/11111111111111111111111111111111",bootId:kind==="null-identity"?null:"fixture-boot",current:null});
  fs.writeFileSync(join(lock,"owner.json"),owner); deps.lockOwnerState=vi.fn(()=>"dead" as const);
  const pair=fs.readFileSync(join(directory(),"app.json"),"utf8"), requests:ApprovalRequest[]=[];
  gate.setLevel(5); const review=vi.fn(async()=>({risk:"low" as const,reason:"fixture"}));gate.setRiskReviewer({enabled:()=>true,review});
  setHandler(async r=>{requests.push(r);return{approved:r.tool!=="app.recover"}});
  await expect(writer.update(id,"Normal","not applied",ctx)).rejects.toThrow();
  expect(requests.some(r=>r.tool==="app.recover"&&r.oneShot)).toBe(true);
  const preview=requests.find(r=>r.tool==="app.recover")!.preview!;
  expect(review).not.toHaveBeenCalled(); expect(preview).toContain(kind==="null-identity"?"identità di avvio non verificabile":"lock creato da un altro host");
  expect(fs.readFileSync(join(lock,"owner.json"),"utf8")).toBe(owner);expect(fs.readFileSync(join(directory(),"app.json"),"utf8")).toBe(pair);expect(html()).toBe("intact");expect(deps.lockOwnerState).not.toHaveBeenCalled();
  gate.clearSessionGrants(ctx.sessionId);setHandler(async()=>({approved:true}));await writer.update(id,"Normal","accepted",ctx);expect(html()).toBe("accepted");
});
it("review correction recognizes a renamed hostname by machine ID and keeps a live same-boot lock refused",async()=>{
  const writer=createAppWriter(deps);await writer.create(id,"Normal","intact",ctx);const lock=join(state,"apps",`.app-lock-${id}`);fs.mkdirSync(lock);
  const owner=JSON.stringify({version:2,appId:id,pid:12345,host:"new DHCP label/11111111111111111111111111111111",bootId:"fixture-boot",current:null});fs.writeFileSync(join(lock,"owner.json"),owner);
  deps.lockOwnerState=vi.fn(()=>"alive" as const);const requests:ApprovalRequest[]=[];setHandler(async r=>{requests.push(r);return{approved:true}});
  await expect(writer.update(id,"Normal","bad",ctx)).rejects.toThrow();expect(deps.lockOwnerState).toHaveBeenCalledWith(12345);expect(requests).toEqual([]);expect(html()).toBe("intact");
  deps.lockOwnerState=vi.fn(()=>"dead" as const);await writer.update(id,"Normal","accepted",ctx);expect(html()).toBe("accepted");expect(requests.some(r=>r.tool==="app.recover")).toBe(true);
});

it.each(["empty", "dead", "unverified"])("offers exact short-ID legacy cleanup with human approval (owner=%s)", async owned => {
  const writer = createAppWriter({ ...deps, lockOwnerState: () => "dead" }); await writer.create(id, "Normal", "v1", ctx);
  const name = `.app-lock-stage-${id}-${"a".repeat(32)}`, stage = join(state, "apps", name); fs.mkdirSync(stage);
  if (owned !== "empty") fs.writeFileSync(join(stage, "owner.json"), JSON.stringify(owned === "unverified" ? { version: 1, appId: id, pid: 12345, current: null } : { version: 2, host: "fixture-host/11111111111111111111111111111111", bootId: "fixture-boot", appId: id, pid: 12345, current: null }));
  const review = vi.fn(async () => ({ risk: "low" as const, reason: "inert fixture" })); gate.setRiskReviewer({ enabled: () => true, review });
  setHandler(async r => { if (r.tool === "app.recover") { expect(r.preview).toContain(name); return { approved: false }; } return { approved: true }; });
  await expect(writer.update(id, "Normal", "denied", ctx)).rejects.toThrow();
  expect(fs.existsSync(stage)).toBe(true); expect(html()).toBe("v1"); expect(review).not.toHaveBeenCalled();
  gate.clearSessionGrants(ctx.sessionId); // A fresh user turn can ask again.
  setHandler(async () => ({ approved: true })); await writer.update(id, "Normal", "accepted", ctx);
  expect(fs.existsSync(stage)).toBe(false); expect(html()).toBe("accepted");
});
it.each(["ENOTDIR", "ELOOP"])("retains a stage after %s and accepts an ordinary update", async code => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const stage = join(state, "apps", `.app-lock-stage.${id}.${"a".repeat(32)}`); fs.mkdirSync(stage);
  const read = vi.mocked(fs.readdirSync), real = read.getMockImplementation()!;
  read.mockImplementation(((path: unknown, options: unknown) => { if (String(path) === stage) throw Object.assign(Error("PRIVATE_STAGE_ERROR_SENTINEL"), { code }); return real(path as never, options as never); }) as never);
  try { const result = await writer.update(id, "Normal", "accepted", ctx); expect(result.recoveryWarnings?.join()).toContain(code); expect(JSON.stringify(result)).not.toContain("PRIVATE_STAGE_ERROR_SENTINEL"); expect(fs.existsSync(stage)).toBe(true); expect(html()).toBe("accepted"); }
  finally { read.mockImplementation(real); }
});
it("retains a short legacy name if the colliding app appears during cleanup approval", async () => {
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx);
  const name = `.app-lock-stage-${id}-${"a".repeat(32)}`, stage = join(state, "apps", name); fs.mkdirSync(stage);
  const collision = join(state, "apps", name.slice(".app-lock-".length));
  setHandler(async r => { if (r.tool === "app.recover") { fs.mkdirSync(collision); fs.writeFileSync(join(collision, "intact"), "other user data"); } return { approved: true }; });
  await expect(writer.update(id, "Normal", "refused", ctx)).rejects.toThrow();
  expect(fs.existsSync(stage)).toBe(true); expect(fs.readFileSync(join(collision, "intact"), "utf8")).toBe("other user data"); expect(html()).toBe("v1");
});
it("reports only the fixed native identity failure reason during human recovery", async () => {
  deps.lockIdentity = async () => ({ host: "ordinary", bootId: null, unavailableReason: "native identity probe wrote to stderr" });
  const writer = createAppWriter(deps); await writer.create(id, "Normal", "v1", ctx); fs.mkdirSync(join(state, "apps", `.app-lock-${id}`));
  let preview = ""; setHandler(async r => { if (r.tool === "app.recover") preview = r.preview ?? ""; return { approved: true }; });
  const result = await writer.update(id, "Normal", "accepted", ctx);
  expect(preview).toContain("native identity probe wrote to stderr"); expect(result.recoveryWarnings?.join()).toContain("native identity probe wrote to stderr"); expect(html()).toBe("accepted");
});
