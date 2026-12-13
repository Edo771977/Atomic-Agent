import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { resolve, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadMediaModel } from "./media-text-download.js";
const io = vi.hoisted(() => ({ download: vi.fn(), rename: vi.fn(), rm: vi.fn(), body: Buffer.from("own fixture"), mutated: false }));
vi.mock("../../../local-llm/downloads/download-file.js", () => ({ downloadFile: (...args: unknown[]) => io.download(...args) }));
vi.mock("node:http", () => ({ createServer: () => Object.assign(new EventEmitter(), { listening: false,
  listen(_port: number, _host: string, callback: () => void) { this.listening = true; callback(); }, address: () => ({ port: 23456 }),
  closeAllConnections: vi.fn(), close(callback: () => void) { this.listening = false; callback(); } }) }));
vi.mock("node:fs/promises", () => ({
  realpath: vi.fn(async (p: string) => p), lstat: vi.fn(async (p: string) => ({ dev: 1n, ino: io.mutated && p.endsWith("models") ? 99n : 1n, size: BigInt(io.body.length), mtimeNs: 1n, ctimeNs: 1n, isFile: () => true })),
  open: vi.fn(async () => ({ stat: async () => ({ dev: 1n, ino: 1n, size: BigInt(io.body.length), mtimeNs: 1n, ctimeNs: 1n, isFile: () => true }), close: vi.fn(),
    read: async (bytes: Buffer, offset: number, length: number, position: number) => ({ bytesRead: io.body.copy(bytes, offset, position, position + length) }) })),
  rename: (...args: unknown[]) => io.rename(...args), rm: (...args: unknown[]) => io.rm(...args),
}));
const folder = resolve("D:/private/request"), project = resolve("D:/project");
const offer = () => ({ kind: "download" as const, path: resolve("D:/models/local.bin"), url: "https://allowed.test/model",
  model: { id: "fixture", file: "local.bin", sizeMb: 1, sizeBytes: io.body.length, sha256: createHash("sha256").update(io.body).digest("hex"), note: "fixture" } });
const policy = { networkAllowed: () => true, allowedDownloadOrigin: () => true };
beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); io.body = Buffer.from("own fixture"); io.mutated = false; io.download.mockResolvedValue(undefined); io.rename.mockResolvedValue(undefined); io.rm.mockResolvedValue(undefined); });
afterEach(() => vi.useRealTimers());
describe("model publication (simulated filesystem, downloader, clock)", () => {
  it("valid digest accepted, download-file reused, single atomic rename, partials removed", async () => {
    const model = offer(); expect(await downloadMediaModel(model, folder, new AbortController().signal, policy, project)).toBe(model.path);
    expect(io.download).toHaveBeenCalledTimes(1); expect(io.download.mock.calls[0]![0]).toMatch(/^http:\/\/127\.0\.0\.1:23456\/[a-f0-9]+$/);
    expect(io.download.mock.calls[0]![2]).toMatchObject({ connections: 1, maxRetries: 0 });
    expect(io.rename).toHaveBeenCalledExactlyOnceWith(join(folder, "model.download"), model.path); expect(io.rm).toHaveBeenCalledTimes(4);
  });
  it("wrong fingerprint is not published; partials removed", async () => {
    const model = offer(); model.model.sha256 = "f".repeat(64);
    await expect(downloadMediaModel(model, folder, new AbortController().signal, policy, project)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledTimes(4);
  });
  it("received size mismatch is not published", async () => {
    const model = offer(); io.body = Buffer.from("different size"); await expect(downloadMediaModel(model, folder, new AbortController().signal, policy, project)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledTimes(4);
  });
  it("above 512 MiB is refused before download", async () => {
    const model = offer(); model.model.sizeBytes = 512 * 1024 * 1024 + 1; await expect(downloadMediaModel(model, folder, new AbortController().signal, policy, project)).rejects.toThrow(); expect(io.download).not.toHaveBeenCalled(); expect(io.rename).not.toHaveBeenCalled();
  });
  it("ten minute total deadline aborts download and removes partials", async () => {
    io.download.mockImplementation((_url, _path, options) => new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("fixed")))));
    const pending = downloadMediaModel(offer(), folder, new AbortController().signal, policy, project);
    const checked = expect(pending).rejects.toThrow(); await vi.advanceTimersByTimeAsync(600001); await checked;
    expect(io.download.mock.calls[0]![2].signal.aborted).toBe(true); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledTimes(4);
  });
  it("turn cancellation after late download prevents publication", async () => {
    const controller = new AbortController(); io.download.mockImplementation(async () => { controller.abort(); });
    await expect(downloadMediaModel(offer(), folder, controller.signal, policy, project)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled(); expect(io.rm).toHaveBeenCalledTimes(4);
  });
  it("offline policy change after download prevents publication", async () => {
    let online = true; io.download.mockImplementation(async () => { online = false; });
    await expect(downloadMediaModel(offer(), folder, new AbortController().signal, { ...policy, networkAllowed: () => online }, project)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled();
  });
  it("download destination parent changed: zero publication", async () => {
    io.download.mockImplementation(async () => { io.mutated = true; });
    await expect(downloadMediaModel(offer(), folder, new AbortController().signal, policy, project)).rejects.toThrow(); expect(io.rename).not.toHaveBeenCalled();
  });
  it("external error sentinel never escapes", async () => {
    io.download.mockRejectedValue(new Error("SENTINEL_MEDIA_ERROR"));
    await expect(downloadMediaModel(offer(), folder, new AbortController().signal, policy, project)).rejects.not.toThrow("SENTINEL_MEDIA_ERROR"); expect(io.rename).not.toHaveBeenCalled();
  });
});
