/** Simulated project, store, approval decisions and replay. No host files. */
import { beforeEach, expect, it, vi } from "vitest";
import { join, resolve } from "node:path";
import { createScenarioConsumer, type ScenarioConsumerDependencies } from "./scenario-consumer.js";
import { scenarioDigest } from "../tools/browser/scenario-store.js";
import type { ScenarioContract } from "../tools/browser/scenario-contract.js";

const io = vi.hoisted(() => ({ real: vi.fn(), stat: vi.fn(), open: vi.fn(), read: vi.fn(), gate: vi.fn(), store: vi.fn(), replay: vi.fn() }));
vi.mock("node:fs/promises", () => ({ realpath: io.real, lstat: io.stat, open: io.open }));
vi.mock("../approval/turn-write-grants.js", () => ({ canonicalTurnWritePath: (path: string) => path }));
vi.mock("../tools/read-scope/read-admitted-file.js", () => ({ readAdmittedFile: io.read }));
vi.mock("../tools/os/fs/fs-require-approval.js", () => ({ requireFsApproval: io.gate }));
vi.mock("../tools/browser/scenario-store.js", async original => ({
  ...await original<typeof import("../tools/browser/scenario-store.js")>(), createScenarioStore: io.store,
}));
vi.mock("../tools/browser/scenario-replay.js", () => ({ createScenarioReplay: io.replay, SCENARIO_REPLAY_LIMITS: { outputBytes: 16384 } }));

const project = resolve("E:/Projects with spaces", "città", "nested");
const sentinel = "SECRET_SENTINEL_8374612";
const definition: ScenarioContract = {
  version: 1, name: "ordinary", createdAt: "2026-12-16T00:00:00.000Z",
  params: [{ name: "private", secret: true }],
  steps: [{ kind: "type", target: { role: "textbox", name: "Title" }, text: "città" },
    { kind: "type", target: { role: "textbox", name: "Password" }, param: "private" },
    { kind: "check", target: { role: "checkbox", name: "Salvato" }, state: "checked" }],
};
const digest = scenarioDigest(definition);
const files = new Map<string, Buffer>();
const missing = () => Object.assign(Error(sentinel), { code: "ENOENT" });
const info = (file: boolean, ino = 12n) => ({ dev: 1n, ino, size: 100n, nlink: 1n, mtimeNs: 1n, ctimeNs: 1n,
  isDirectory: () => !file, isFile: () => file, isSymbolicLink: () => false });
let abort: AbortController, execute: (text: string, session?: string) => ReturnType<ReturnType<typeof createScenarioConsumer>["execute"]>;
const present = vi.fn(), requestParameter = vi.fn(async () => sentinel), trust = vi.fn(), dispatch = vi.fn();
let replaced = false;
let source: ScenarioContract;
beforeEach(() => {
  vi.resetAllMocks(); files.clear(); replaced = false; source = structuredClone(definition);
  abort = new AbortController();
  io.real.mockImplementation(async (path: string) => {
    if (path === join(project, "escape")) return resolve(project, "..");
    if (path === join(project, "alias")) return join(project, "sub");
    if (path === join(project, "missing")) throw missing();
    return path;
  });
  io.stat.mockImplementation(async (path: string) => {
    if (files.has(path)) return info(true, replaced ? 99n : 12n);
    if (path.endsWith(".json")) throw missing();
    return info(false, 8n);
  });
  io.read.mockImplementation(async path => files.get(path));
  io.open.mockImplementation(async (path, flags) => {
    expect(flags).toBe("wx");
    if (files.has(path)) throw Object.assign(Error(sentinel), { code: "EEXIST" });
    files.set(path, Buffer.alloc(0));
    return { stat: async () => info(true), writeFile: async (bytes: string) => { files.set(path, Buffer.from(bytes)); }, close: async () => {} };
  });
  io.store.mockImplementation(() => {
    let trusted = true;
    return { list: async () => ["ordinary"], get: async () => ({ scenario: source, trusted, hash: scenarioDigest(source), value: sentinel }),
      save: async (raw: string) => ({ name: "ordinary", hash: scenarioDigest(JSON.parse(raw)) }),
      forgetTrust: async () => { trusted = false; }, trust: async () => { trust(); trusted = true; } };
  });
  io.replay.mockReturnValue({ run: async () => ({ hash: digest, completed: 3, text: "ok" }) });
  const deps = { enabled: () => true, browserEnabled: () => true, stateDir: () => join(project, "state"),
    protectedInputs: () => [join(project, "protected")], memoryEnabled: () => true, approval: { trustConfigPaths: [join(project, "config.json")] },
    checkRead: async () => null, backend: () => ({ scenarioReplayAllowed: () => true }), policy: () => ({}),
    dispatchGuard: () => null, onDispatch: dispatch, maskOutput: (s: string) => s.replaceAll(sentinel, "[masked]") } as unknown as ScenarioConsumerDependencies;
  const consumer = createScenarioConsumer(deps);
  execute = (text, sessionId = "first") => consumer.execute(text, { workingDir: project, sessionId, stepIndex: 0, signal: abort.signal }, { present, requestParameter });
});
const normal = 'export ordinary "alias/riunione città.json"';
it.each(["/root.json", "D:\\file.json", "\\\\server\\share\\a.json", "../outside.json", "escape/file.json",
  "protected/x.json", "config.json", "state/x.json", "missing/a.json", "a.txt",
  "a:b.json", "CON.json", "NUL.json", "LPT1/a.json", "a./b.json", "a /b.json", "a.json ", "a\nb.json",
  "a\u202eb.json", "a\u200bb.json", "a\u2060b.json", "a\ufeffb.json", "a\u0001b.json"])("rejects %j before approval then accepts an internal link", async path => {
  const result = await execute('export ordinary "' + path + '"');
  expect(result.ok).toBe(false); expect(result.text).toMatch(/human/i);
  expect(io.gate).not.toHaveBeenCalled(); expect(io.open).not.toHaveBeenCalled();
  expect((await execute(normal)).ok).toBe(true);
});
it.each(["deny", "cancel", "identity", "bytes", "exists", "race", "parent"])("stops export on %s", async mode => {
  const path = join(project, "sub", "riunione città.json");
  if (mode === "exists") files.set(path, Buffer.from("keep"));
  io.gate.mockImplementation(async () => {
    if (mode === "deny") throw Error(sentinel);
    if (mode === "cancel") abort.abort();
    if (mode === "identity") replaced = true;
    if (mode === "bytes") io.read.mockResolvedValue(Buffer.from("different"));
    if (mode === "race") files.set(path, Buffer.from("keep"));
    if (mode === "parent") io.real.mockImplementation(async p => p === join(project, "alias") ? resolve(project, "..") : p);
  });
  const result = await execute(normal);
  expect(result.ok).toBe(false); expect(result.text).toMatch(/human/i); expect(result.text).not.toContain(sentinel);
  if (mode === "exists" || mode === "race") {
    expect(result.text).toMatch(/exists/i); expect(files.get(path)?.toString()).toBe("keep");
  } else if (mode === "bytes" || mode === "identity") expect(files.has(path)).toBe(true);
  else expect(io.open).not.toHaveBeenCalled();
  if (mode !== "exists") expect(io.gate).toHaveBeenCalledOnce();
});
it("previews exact canonical bytes, imports untrusted and asks for fresh trust before replay", async () => {
  const result = await execute(normal);
  expect(result.ok, result.text).toBe(true);
  const bytes = files.get(join(project, "sub", "riunione città.json"))!.toString();
  expect(JSON.parse(bytes)).toEqual(definition);
  expect(io.read).toHaveBeenCalledWith(join(project, "sub", "riunione città.json"), Buffer.byteLength(bytes), abort.signal, true, expect.objectContaining({ ino: 12n, dev: 1n }));
  expect(result.text).toContain(digest); expect(result.text).toContain("riunione città.json");
  expect(present).toHaveBeenCalledBefore(io.gate); expect(io.gate).toHaveBeenCalledBefore(io.open);
  const preview = present.mock.calls[0]![0];
  for (const part of [bytes, digest, "riunione città.json", "This step contains plain text that will be written to the file."]) expect(preview).toContain(part);
  expect((await execute('export ordinary "copy.json"')).ok).toBe(true);
  expect(files.get(join(project, "copy.json"))!.toString()).toBe(bytes);
  expect(requestParameter).not.toHaveBeenCalled(); expect(io.replay).not.toHaveBeenCalled();
  expect((await execute("save copy.json", "fresh")).text).toContain(digest);
  expect((await execute("list", "fresh")).text).toContain("not trusted");
  expect((await execute("replay ordinary", "fresh")).ok).toBe(true);
  expect(trust).toHaveBeenCalledBefore(io.replay);
  expect(JSON.stringify([result, bytes, present.mock.calls, dispatch.mock.calls, io.gate.mock.calls])).not.toContain(sentinel);
});

it.each(["credential", "agent path"])("keeps %s out of preview and the project", async mode => {
  source.steps.push({ kind: "type", target: { role: "textbox", name: "City" },
    text: mode === "credential" ? sentinel : join(project, "state", "sessions") });
  expect((await execute(normal)).ok).toBe(false);
  expect(present).not.toHaveBeenCalled(); expect(io.gate).not.toHaveBeenCalled();
  source.steps.pop();
  expect((await execute(normal)).ok).toBe(true);
});

it.each(["flow~1.json", "A~1.json", "report~final.json", "LONGNAM~1.X/x.json", "ABCDEF~12/x.json", "SHORT~1.LONG/x.json"])("allows ordinary %s", async path => {
  expect((await execute('export ordinary "' + path + '"')).ok).toBe(true);
});
it.each(["PROGRA~1.JSO", "PROGRA~1", "ABC~1234"])("checks short directory %s only on Windows", async dir => {
  const result = await execute('export ordinary "' + dir + '/a.json"');
  expect(result.ok).toBe(process.platform !== "win32");
  if (process.platform === "win32") expect(io.gate).not.toHaveBeenCalled();
  expect((await execute(normal)).ok).toBe(true);
});
it("trims only outside the export command", async () => {
  expect((await execute("   " + normal + "   ")).ok).toBe(true);
  expect(files.has(join(project, "sub", "riunione città.json"))).toBe(true);
});


it("keeps the legacy hash and round trips typed constraints without trust or answers", async () => {
  expect(digest).toBe("a76649bf9100ac1880a7231b1f8fdde4d212d4c1f20379392a553cf7906bf1f1");
  source.params = [{ name: "private", secret: true, type: "integer", min: 1, max: 999 },
    { name: "unit", secret: false, type: "enum", values: ["pz", "kg"] }];
  const hash = scenarioDigest(source);
  expect((await execute(normal)).text).toContain(hash);
  const bytes = files.get(join(project, "sub", "riunione città.json"))!.toString();
  expect(JSON.parse(bytes)).toEqual(source);
  expect((await execute('save "sub/riunione città.json"')).text).toContain(hash);
  expect((await execute("list")).text).toContain("not trusted");
  expect(JSON.stringify([bytes, present.mock.calls, dispatch.mock.calls, io.gate.mock.calls])).not.toContain(sentinel);
});

it("exports and reimports literal text without inheriting trust", async () => {
  source.steps.push({ kind: "text", text: "Ordine salvato", timeoutMs: 5000 });
  const hash = scenarioDigest(source);
  expect(hash).not.toBe(digest);
  expect((await execute(normal)).text).toContain(hash);
  expect(JSON.parse(files.get(join(project, "sub", "riunione città.json"))!.toString())).toEqual(source);
  expect((await execute('save "sub/riunione città.json"')).text).toContain(hash);
  expect((await execute("list")).text).toContain("not trusted");
});

it("round trips value literals and references without answers or trust", async () => {
  const target = { role: "textbox", name: "City" } as const;
  source.params.push({ name: "city", type: "text", secret: false });
  source.steps.push({ kind: "value", target, value: "" }, { kind: "value", target, param: "city" });
  const hash = scenarioDigest(source);
  expect((await execute(normal)).text).toContain(hash);
  expect(JSON.parse(files.get(join(project, "sub", "riunione città.json"))!.toString())).toEqual(source);
  expect((await execute('save "sub/riunione città.json"')).text).toContain(hash);
  expect((await execute("list")).text).toContain("not trusted");
  expect(requestParameter).not.toHaveBeenCalled();
});