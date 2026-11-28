import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CORE_VERSION, coreSessionPath, coreVersionDir, writeCoreJson } from "./core-state.js";
import { loadCoreSession, stopCoreSession } from "./core-sessions.js";
import * as operation from "./core-operation.js";
import { waitForPendingExitOnPort } from "./core-pending-exit.js";

const core = vi.hoisted(() => ({ call: vi.fn(), snapshot: vi.fn(), instanceId: "new-owner" }));
vi.mock("./core-client.js", () => ({
  withCoreClient: async (_d: string, _v: string, fn: (c: typeof core) => Promise<unknown>) => fn(core),
  connectCore: vi.fn(), ensureCore: vi.fn(),
}));
let dir: string;
const port = 19381;
const session = { pid: process.pid, port, provider: "llamacpp", model_id: "test", model_path: "/test.gguf", is_embedding: false, api_key: "new-key" };
beforeEach(() => {
  vi.resetAllMocks();
  dir = mkdtempSync(join(tmpdir(), "pending-expiry-"));
  const binary = join(dir, "binary"); writeFileSync(binary, "fixture");
  writeCoreJson(join(coreVersionDir(dir, CORE_VERSION), "backend.json"), { coreVersion: CORE_VERSION, provider: "llamacpp", binary, version: "test", backend: "test" });
  core.snapshot.mockResolvedValue({ sessions: [] });
  core.call.mockImplementation(async (_path: string, body: { port?: number }) => ({ session: { ...session, port: body.port ?? port }, created: true }));
});
afterEach(() => { vi.restoreAllMocks(); rmSync(dir, { recursive: true, force: true }); });
function pending(written: number): void {
  writeCoreJson(coreSessionPath(dir, "chat"), { ...session, api_key: "old-key", coreVersion: CORE_VERSION, instanceId: "old-owner", awaitingExit: true });
  const time = new Date(written); utimesSync(coreSessionPath(dir, "chat"), time, time);
}
const load = () => loadCoreSession(dir, { role: "chat", modelId: "test", modelPath: "/test.gguf", port, args: [], pendingExitWaitMs: 0 });
describe("stale awaitingExit cannot pin a reused live pid forever", () => {
  it("forgets a pre-boot record and loads without waiting on or signalling the reused pid", async () => {
    const now = Date.now(); pending(now - 60_000);
    vi.spyOn(operation, "machineBootTimeMs").mockReturnValue(now - 10_000);
    const kill = vi.spyOn(process, "kill");
    await expect(load()).resolves.toMatchObject({ api_key: "new-key" });
    expect(kill).not.toHaveBeenCalled();
    expect(JSON.parse(readFileSync(coreSessionPath(dir, "chat"), "utf8"))).not.toHaveProperty("awaitingExit");
  });
  it("expires a year-old record even if boot time is unavailable, on the same or a new port", async () => {
    pending(Date.now() - 366 * 24 * 60 * 60 * 1000);
    vi.spyOn(operation, "machineBootTimeMs").mockReturnValue(Number.NaN);
    await expect(loadCoreSession(dir, { role: "chat", modelId: "test", modelPath: "/test.gguf", port: port + 1, args: [], pendingExitWaitMs: 0 })).resolves.toBeDefined();
  });
  it("stop discards an expired record without probing, unloading or signalling its live reused pid", async () => {
    pending(Date.now() - 366 * 24 * 60 * 60 * 1000);
    const kill = vi.spyOn(process, "kill");
    await expect(stopCoreSession(dir, "chat", { releaseWaitMs: 0 })).resolves.toBe(true);
    expect(existsSync(coreSessionPath(dir, "chat"))).toBe(false);
    expect(kill).not.toHaveBeenCalled();
    expect(core.call).not.toHaveBeenCalled();
  });
  it("keeps a fresh slow server record but gives no instruction to terminate an unverified pid", async () => {
    pending(Date.now());
    await expect(waitForPendingExitOnPort(dir, port, 0)).rejects.toThrow(/has not released/);
    const error = await waitForPendingExitOnPort(dir, port, 0).catch(e => e);
    expect(error.message).not.toMatch(/pid|end that process|kill|terminate (?:it|the|that)/i);
    expect(existsSync(coreSessionPath(dir, "chat"))).toBe(true);
  });
});
