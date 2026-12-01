import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveEmbeddingPidFilePath, resolvePidFilePath, resolveVersionFilePath } from "../backend-paths.js";
import { defaultReclaimDeps, reclaimManagedPort } from "./port-reclaim.js";

const identity = vi.hoisted(() => vi.fn());
vi.mock("./windows-engine-identity.js", () => ({ readWindowsEngineIdentity: identity }));
vi.mock("node:child_process", async original => ({ ...await original<typeof import("node:child_process")>(), execFileSync: vi.fn() }));
const dirs: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("Windows reclaim of a provisional record from another process", () => {
  it.each(["chat", "embedding"] as const)("bounds hung CIM verification to three seconds before the separate adoption probe: %s", async role => {
    vi.spyOn(process, "platform", "get").mockReturnValue("win32");
    const dir = mkdtempSync(join(tmpdir(), "reclaim-cim-bound-")); dirs.push(dir);
    mkdirSync(join(dir, "backend")); const bin = join(dir, "backend", "llama-server.exe"); writeFileSync(bin, "fixture");
    writeFileSync(resolveVersionFilePath(dir), "{}"); const pid = 4242; const port = 19821;
    const path = role === "chat" ? resolvePidFilePath(dir) : resolveEmbeddingPidFilePath(dir);
    writeFileSync(path, String(pid)); writeFileSync(`${path}.identity.json`, JSON.stringify({ pid, pidExecutable: bin, recordedAtMs: Date.now() }));
    identity.mockImplementation((_pid: number, timeoutMs: number) => new Promise(resolve => setTimeout(() => resolve({}), timeoutMs)));
    const kill = vi.spyOn(process, "kill").mockImplementation(() => true);
    const deps = { ...defaultReclaimDeps(), findHolder: async () => ({ pid, executable: bin, atagDataDir: dir }),
      portOpen: async (p: number) => p === port, servedModels: async () => ["m1"], healthy: async () => true };
    vi.useFakeTimers();
    try {
      let settled = false;
      const pending = reclaimManagedPort({ port, role, ownDataDir: dir, alias: "m2", avoidPorts: [] }, deps).then(result => { settled = true; return result; });
      await vi.advanceTimersByTimeAsync(3001);
      expect(identity.mock.calls[0]?.[1]).toBe(3000);
      await vi.advanceTimersByTimeAsync(3000); expect(settled).toBe(true);
      const result = await pending; expect(result.kind).toBe("moved");
      expect(result.kind === "moved" && result.why).toContain("no verified managed process identity");
      expect(execFileSync).not.toHaveBeenCalled(); expect(kill).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it.each(["m1", "m2", "unreadable"])("recovers or refuses the provisional holder: %s", async requested => {
    vi.spyOn(process, "platform", "get").mockReturnValue("win32");
    const dir = mkdtempSync(join(tmpdir(), "reclaim-provisional-")); dirs.push(dir);
    mkdirSync(join(dir, "backend"));
    const bin = join(dir, "backend", "llama-server.exe"); writeFileSync(bin, "fixture");
    writeFileSync(resolveVersionFilePath(dir), "{}");
    const pid = 4242; const path = resolvePidFilePath(dir); const port = 19821;
    writeFileSync(path, String(pid));
    writeFileSync(`${path}.identity.json`, JSON.stringify({ pid, pidExecutable: bin, recordedAtMs: Date.now() }));
    identity.mockResolvedValue(requested === "unreadable" ? {} : { pidStartTimeMs: 1700000000000, pidExecutable: bin });
    let open = true;
    vi.spyOn(process, "kill").mockImplementation((_pid, signal) => {
      expect(signal).toBe(0);
      if (!open) throw Object.assign(new Error("gone"), { code: "ESRCH" });
      return true;
    });
    vi.mocked(execFileSync).mockImplementation(() => { open = false; return Buffer.alloc(0); });
    const deps = { ...defaultReclaimDeps(), findHolder: async () => ({ pid, executable: bin, atagDataDir: dir }),
      portOpen: async (p: number) => p === port && open, servedModels: async () => ["m1"], healthy: async () => true, waitMs: 10 };
    const result = await reclaimManagedPort({ port, role: "chat", ownDataDir: dir, alias: requested, avoidPorts: [] }, deps);
    expect(result.kind).toBe(requested === "m2" ? "stopped" : requested === "m1" ? "adopted" : "moved");
    expect(execFileSync).toHaveBeenCalledTimes(requested === "m2" ? 1 : 0);
    if (requested === "m2") expect(execFileSync).toHaveBeenCalledWith("taskkill", ["/PID", String(pid), "/T", "/F"], expect.any(Object));
    if (requested === "unreadable") {
      expect(result.kind === "moved" && result.why).toContain("no verified managed process identity");
      expect(open).toBe(true);
    } else expect(JSON.parse(readFileSync(`${path}.identity.json`, "utf8")).pidStartTimeMs).toBe(1700000000000);
  });
});
