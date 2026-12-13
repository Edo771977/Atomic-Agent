import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { resolve, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadMediaModel } from "./media-text-download.js";
const io = vi.hoisted(() => ({ download: vi.fn(), rename: vi.fn(), rm: vi.fn(), body: Buffer.from("own fixture"), mutated: false,
  mkdtemp: vi.fn(), verify: vi.fn(), aliases: new Map<string, string>(), stageMutated: false }));
vi.mock("../../../local-llm/downloads/download-file.js", () => ({ downloadFile: (...args: unknown[]) => io.download(...args) }));
vi.mock("node:http", () => ({ createServer: () => Object.assign(new EventEmitter(), { listening: false,
  listen(_port: number, _host: string, callback: () => void) { this.listening = true; callback(); }, address: () => ({ port: 23456 }),
  closeAllConnections: vi.fn(), close(callback: () => void) { this.listening = false; callback(); } }) }));
vi.mock("node:fs/promises", () => ({
  realpath: vi.fn(async (p: string) => io.aliases.get(p) ?? p), lstat: vi.fn(async (p: string) => ({ dev: p.includes("private") ? 2n : 1n,
    ino: io.mutated && p.endsWith("models") ? 99n : io.stageMutated && p.includes(".media-model-") && !p.includes("model.download") ? 88n : 1n,
    size: BigInt(io.body.length), mtimeNs: 1n, ctimeNs: 1n, isFile: () => true, isDirectory: () => !p.includes("model.download") })),
  mkdtemp: (...args: unknown[]) => io.mkdtemp(...args),
  open: vi.fn(async (p: string) => ({ stat: async () => ({ dev: p.includes("private") ? 2n : 1n, ino: 1n, size: BigInt(io.body.length), mtimeNs: 1n, ctimeNs: 1n, isFile: () => true }), close: vi.fn(),
    read: async (bytes: Buffer, offset: number, length: number, position: number) => ({ bytesRead: io.body.copy(bytes, offset, position, position + length) }) })),
  rename: (...args: unknown[]) => io.rename(...args), rm: (...args: unknown[]) => io.rm(...args),
}));
const folder = resolve("D:/private/request"), project = resolve("D:/project"), stage = join(resolve("D:/models"), ".media-model-random");
const offer = () => ({ kind: "download" as const, path: resolve("D:/models/local.bin"), url: "https://allowed.test/model",
  model: { id: "fixture", file: "local.bin", sizeMb: 1, sizeBytes: io.body.length, sha256: createHash("sha256").update(io.body).digest("hex"), note: "fixture" } });
const policy = { networkAllowed: () => true, allowedDownloadOrigin: () => true };
const download = (model: ReturnType<typeof offer>, signal = new AbortController().signal, currentPolicy = policy) =>
  downloadMediaModel(model, signal, currentPolicy, project, io.verify);
beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); io.aliases.clear(); io.body = Buffer.from("own fixture"); io.mutated = false;
  io.download.mockReset().mockResolvedValue(undefined); io.rename.mockReset().mockResolvedValue(undefined); io.rm.mockResolvedValue(undefined);
  io.mkdtemp.mockImplementation(async prefix => prefix + "random"); io.verify.mockReset().mockResolvedValue(true); io.stageMutated = false; });
afterEach(() => vi.useRealTimers());
describe("model publication (simulated filesystem, downloader, clock)", () => {
  it("different request and model volumes publish from a private sibling stage and remove it", async () => {
    const model = offer(); io.rename.mockImplementation(async (from: string) => { if (from.startsWith(folder)) throw Object.assign(new Error("cross volume"), { code: "EXDEV" }); });
    expect(await download(model)).toBe(model.path);
    expect(io.download).toHaveBeenCalledTimes(1); expect(io.mkdtemp.mock.calls[0]![0]).toContain(resolve("D:/models"));
    expect(io.rm).toHaveBeenCalledWith(expect.stringContaining("media-model-"), { recursive: true, force: true });
  });
  it("model directory alias is canonicalized before staging and publication", async () => {
    const model = { ...offer(), path: resolve("D:/MODEL~1/local.bin") }; io.aliases.set(resolve("D:/MODEL~1"), resolve("D:/models"));
    expect(await download(model)).toBe(resolve("D:/models/local.bin"));
    expect(io.rename.mock.calls[0]![1]).toBe(resolve("D:/models/local.bin"));
  });
  it("valid digest accepted, download-file reused, single atomic rename, partials removed", async () => {
    const model = offer(); expect(await download(model)).toBe(model.path);
    expect(io.download).toHaveBeenCalledTimes(1); expect(io.download.mock.calls[0]![0]).toMatch(/^http:\/\/127\.0\.0\.1:23456\/[a-f0-9]+$/);
    expect(io.download.mock.calls[0]![2]).toMatchObject({ connections: 1, maxRetries: 0 });
    expect(io.rename).toHaveBeenCalledExactlyOnceWith(join(stage, "model.download"), model.path);
    expect(io.verify).toHaveBeenCalledWith(stage); expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
  it("wrong fingerprint is not published; partials removed", async () => {
    const model = offer(); model.model.sha256 = "f".repeat(64);
    await expect(download(model)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
  it("received size mismatch is not published", async () => {
    const model = offer(); io.body = Buffer.from("different size"); await expect(download(model)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
  it("above 512 MiB is refused before download", async () => {
    const model = offer(); model.model.sizeBytes = 512 * 1024 * 1024 + 1; await expect(download(model)).rejects.toThrow(); expect(io.download).not.toHaveBeenCalled(); expect(io.rename).not.toHaveBeenCalled();
  });
  it("ten minute total deadline aborts download and removes partials", async () => {
    io.download.mockImplementation((_url, _path, options) => new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("fixed")))));
    const pending = download(offer());
    const checked = expect(pending).rejects.toThrow(); await vi.advanceTimersByTimeAsync(600001); await checked;
    expect(io.download.mock.calls[0]![2].signal.aborted).toBe(true); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
  it("turn cancellation after late download prevents publication", async () => {
    const controller = new AbortController(); io.download.mockImplementation(async () => { controller.abort(); });
    await expect(download(offer(), controller.signal)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
  it("offline policy change after download prevents publication", async () => {
    let online = true; io.download.mockImplementation(async () => { online = false; });
    await expect(download(offer(), new AbortController().signal, { ...policy, networkAllowed: () => online })).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled();
  });
  it("download destination parent changed: zero publication", async () => {
    io.download.mockImplementation(async () => { io.mutated = true; });
    await expect(download(offer())).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled();
  });
  it("external error sentinel never escapes", async () => {
    io.download.mockRejectedValue(new Error("SENTINEL_MEDIA_ERROR"));
    await expect(download(offer())).rejects.not.toThrow("SENTINEL_MEDIA_ERROR"); expect(io.rename).not.toHaveBeenCalled();
  });
  it("unattested private model stage makes zero download requests and is removed", async () => {
    io.verify.mockResolvedValue(false); await expect(download(offer())).rejects.toThrow();
    expect(io.download).not.toHaveBeenCalled(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
  it("model stage replaced during privacy verification is refused before download", async () => {
    io.verify.mockImplementation(async () => { io.stageMutated = true; return true; }); await expect(download(offer())).rejects.toThrow();
    expect(io.download).not.toHaveBeenCalled(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
  it("model directory alias into the project is refused before staging or download", async () => {
    const model = { ...offer(), path: resolve("D:/MODEL~1/local.bin") }; io.aliases.set(resolve("D:/MODEL~1"), project);
    await expect(download(model)).rejects.toThrow(); expect(io.mkdtemp).not.toHaveBeenCalled(); expect(io.download).not.toHaveBeenCalled();
  });
  it("private model stage is removed after an atomic publication error", async () => {
    io.rename.mockRejectedValue(new Error("publication failed")); await expect(download(offer())).rejects.toThrow();
    expect(io.rm).toHaveBeenCalledExactlyOnceWith(stage, { recursive: true, force: true });
  });
});
