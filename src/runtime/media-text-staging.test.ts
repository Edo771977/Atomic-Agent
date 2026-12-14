import { join, resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { mediaTextDirectories, removeOldMediaModelStages } from "./media-text-directories.js";

const io = vi.hoisted(() => ({ lstat: vi.fn(), mkdtemp: vi.fn(), realpath: vi.fn(), readdir: vi.fn(), rm: vi.fn() }));
const acl = vi.hoisted(() => ({ hasOwnerOnlyWindowsDirectoryAcl: vi.fn(), restrictWindowsDirectoryAcl: vi.fn() }));
vi.mock("node:fs/promises", () => io);
vi.mock("../config/windows-acl.js", () => acl);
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

it("sets the current user as owner of the empty request directory under an elevated Windows token", async () => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...platform, value: "win32" });
  try {
    const state = resolve("fixture agent data");
    const scratch = join(state, "media-text-fixture");
    const request = join(scratch, "media-request-fixture");
    const ownerOnly = new Set<string>();
    acl.restrictWindowsDirectoryAcl.mockImplementation((path: string) => {
      ownerOnly.add(path);
      return true;
    });
    acl.hasOwnerOnlyWindowsDirectoryAcl.mockImplementation((path: string) => ownerOnly.has(path));
    io.mkdtemp.mockResolvedValue(scratch);
    const directories = mediaTextDirectories(state, models, project, new AbortController().signal);
    expect(await directories.prepare()).toBe(scratch);
    expect(await directories.verify(scratch)).toBe(true);
    expect(ownerOnly.has(request)).toBe(false);
    expect(await directories.verify(request)).toBe(true);
    expect(acl.restrictWindowsDirectoryAcl).toHaveBeenLastCalledWith(request);
  } finally {
    Object.defineProperty(process, "platform", platform);
  }
});
