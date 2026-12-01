import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../core/core-state.js", async () => ({
  ...await vi.importActual<typeof import("../core/core-state.js")>("../core/core-state.js"),
  readCoreSession: vi.fn(),
}));
vi.mock("./engine-pid-identity.js", async () => ({
  ...await vi.importActual<typeof import("./engine-pid-identity.js")>("./engine-pid-identity.js"),
  findRegisteredEnginePortHolder: vi.fn(),
  judgeEnginePid: vi.fn(),
}));

import { readCoreSession, type CoreSessionRecord } from "../core/core-state.js";
import { withCoreOperation } from "../core/core-operation.js";
import { findRegisteredEnginePortHolder, judgeEnginePid } from "./engine-pid-identity.js";
import { defaultReclaimDeps, reclaimManagedPort, type ReclaimRequest } from "./port-reclaim.js";

const dirs: string[] = [];
afterEach(() => { vi.resetAllMocks(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "core-reclaim-ownership-")); dirs.push(dir);
  const request: ReclaimRequest = { ownDataDir: dir, role: "chat", port: 19091, alias: "model", avoidPorts: [], move: false };
  const record: CoreSessionRecord = { pid: 42000, port: 19091, model_id: "model", pidStartTimeMs: 1700000000000, coreVersion: "0.18.6", instanceId: "fixture", model_path: "fixture.gguf", api_key: "fixture-key", is_embedding: false, provider: "llamacpp" };
  const holder = { pid: 42000, executable: join(dir, "core/versions/v/data/llama-server"), atagDataDir: dir, coreManaged: true };
  vi.mocked(readCoreSession).mockReturnValue(record);
  vi.mocked(findRegisteredEnginePortHolder).mockResolvedValue(holder);
  vi.mocked(judgeEnginePid).mockResolvedValue({ signal: true });
  const deps = { ...defaultReclaimDeps(), portOpen: async () => true, healthy: async () => true };
  return { dir, request, holder, deps };
}

describe("Core clearance ownership under the operation lock", () => {
  it("checks start identity and writes adoption while holding the lock, without authenticated model probes", async () => {
    const f = fixture();
    const models = vi.fn(async () => ["model"]); f.deps.servedModels = models;
    vi.mocked(judgeEnginePid).mockImplementation(async () => {
      expect(existsSync(join(f.dir, "core/operation.lock"))).toBe(true);
      return { signal: true };
    });
    expect(await reclaimManagedPort(f.request, f.deps)).toEqual({ kind: "adopted", pid: 42000 });
    expect(existsSync(join(f.dir, "llama-server.pid"))).toBe(true);
    expect(existsSync(join(f.dir, "core/operation.lock"))).toBe(false);
    expect(models).not.toHaveBeenCalled();
  });

  it("does not revive a record unloaded while clearance waited for the lock", async () => {
    const f = fixture();
    let pending!: ReturnType<typeof reclaimManagedPort>;
    await withCoreOperation(f.dir, async () => {
      pending = reclaimManagedPort(f.request, f.deps);
      await new Promise(resolve => setTimeout(resolve, 20));
      vi.mocked(readCoreSession).mockReturnValue(null);
    });
    expect(await pending).toMatchObject({ kind: "held" });
    expect(existsSync(join(f.dir, "llama-server.pid"))).toBe(false);
    expect(judgeEnginePid).not.toHaveBeenCalled();
  });

  it("rejects a listener replaced during the asynchronous identity probe", async () => {
    const f = fixture();
    vi.mocked(judgeEnginePid).mockImplementation(async () => {
      vi.mocked(findRegisteredEnginePortHolder).mockResolvedValue({ ...f.holder, pid: 42001 });
      return { signal: true };
    });
    expect(await reclaimManagedPort(f.request, f.deps)).toMatchObject({ kind: "held" });
    expect(existsSync(join(f.dir, "llama-server.pid"))).toBe(false);
  });
});
