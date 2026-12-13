import { join, resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { removeOldMediaModelStages } from "./media-text-directories.js";

const io = vi.hoisted(() => ({ lstat: vi.fn(), realpath: vi.fn(), readdir: vi.fn(), rm: vi.fn() }));
vi.mock("node:fs/promises", () => io);
const project = resolve("project with spaces 音声", "subfolder");
const models = resolve("agent data", "whisper");
const now = 5_000_000;
const stale = now - 3_600_001;
const info = (isDirectory = true, mtimeMs = stale) => ({ isDirectory: () => isDirectory, mtimeMs, dev: 100, ino: 200 });
beforeEach(() => {
  vi.resetAllMocks();
  io.realpath.mockImplementation(async (path: string) => path);
  io.lstat.mockImplementation(async (path: string) => path === join(models, ".media-model-recent") ? info(true, now - 10) :
    path === join(models, ".media-model-link") || path === join(models, ".media-model-file") ? info(false) : info());
  io.readdir.mockResolvedValue([".media-model-orphan", ".media-model-recent", ".media-model-link", ".media-model-file", "unrelated"]);
});
const cleanup = () => removeOldMediaModelStages(models, project, new AbortController().signal, now);
it("removes one old model stage and keeps a recent stage, file and ordinary folder", async () => {
  await cleanup();
  expect(io.rm.mock.calls).toEqual([[join(models, ".media-model-orphan"), { recursive: true, force: true }]]);
});
it("never resolves the symbolic-link entry or enumerates a directory outside the models folder", async () => {
  await cleanup();
  expect(io.realpath).not.toHaveBeenCalledWith(join(models, ".media-model-link"));
  expect(io.readdir.mock.calls).toEqual([[models]]);
  expect(io.lstat).not.toHaveBeenCalledWith(join(project, ".media-model-orphan"));
  expect(io.rm).not.toHaveBeenCalledWith(join(project, ".media-model-orphan"), expect.anything());
});
it("does not enter a model directory linked to another directory", async () => {
  io.lstat.mockResolvedValue(info(false));
  await cleanup();
  expect(io.readdir).not.toHaveBeenCalled();
  expect(io.rm).not.toHaveBeenCalled();
});
