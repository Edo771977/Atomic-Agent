import { expect, it, vi } from "vitest";
import { join } from "node:path";
import { release } from "./release.js";
import { prepare } from "./host.js";

const fs = vi.hoisted(() => ({
  access: vi.fn(), realpath: vi.fn(), readdir: vi.fn(), lstat: vi.fn(), open: vi.fn(),
}));
vi.mock("node:fs/promises", async original => ({...await original<typeof import("node:fs/promises")>(), ...fs}));

it("inspects the resolved external server and models, stopping at trusted parents", async () => {
  const installed = join("/private", "vision", "b13494", "llama-server");
  const target = join("/opt", "server files", "llama-server");
  const model = join("/home", "u", "llm", "weights");
  const projector = join("/home", "u", "llm", "projection");
  const marker = Error("digest reached");
  fs.realpath.mockImplementation(async path => path === installed ? target : path);
  fs.readdir.mockResolvedValue(["llama-server", ...Object.keys(release.linux)]);
  fs.open.mockRejectedValue(marker);
  fs.lstat.mockImplementation(async path => ({
    uid: path === join("/opt") || path === join("/home") ? 0n : 42n,
    ino: 1n, mode: 0o755n, isSymbolicLink: () => false, isDirectory: () => true, isFile: () => true,
  }));
  vi.spyOn(process, "platform", "get").mockReturnValue("linux");
  const original = process.getuid;
  process.getuid = () => 42;
  try {
    await expect(prepare(model, projector, "/private", new AbortController().signal)).rejects.toBe(marker);
    expect(fs.readdir).toHaveBeenCalledWith(join("/opt","server files"));
    expect(fs.lstat).toHaveBeenCalledWith(target, {bigint:true});
    for (const dir of ["/home", "/opt"]) expect(fs.lstat).toHaveBeenCalledWith(join(dir), {bigint:true});
  } finally {
    if (original) process.getuid = original;
    else delete process.getuid;
    vi.restoreAllMocks();
  }
});
