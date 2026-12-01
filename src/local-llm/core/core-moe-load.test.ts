import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getLocalModelDef } from "../catalog/models-catalog.js";
import { encodeSyntheticGguf } from "../catalog/gguf-metadata.fixtures.js";
import { resolveModelFilePath } from "../backend-paths.js";
import { startDaemon } from "../server/daemon-lifecycle.js";
import { cpuMoeBackendIdentity, installedPlacementBuild } from "./core-moe-backend.js";
import { loadCoreSession } from "./core-sessions.js";
import { CORE_VERSION, coreBinary, coreVersionDir, coreRoot } from "./core-state.js";

const stubs = vi.hoisted(() => ({ withCoreClient: vi.fn(), pending: vi.fn() }));
vi.mock("./core-client.js", async (original) => ({
  ...await original<typeof import("./core-client.js")>(),
  withCoreClient: stubs.withCoreClient,
}));
vi.mock("./core-pending-exit.js", async (original) => ({
  ...await original<typeof import("./core-pending-exit.js")>(),
  waitForPendingExitOnPort: stubs.pending,
}));

const port = 19377;
const model = getLocalModelDef("qwen-3.5-4b");
const syntheticHeader = (blockCount = 8) => encodeSyntheticGguf({
  "general.architecture": "llama", "llama.block_count": blockCount,
  "llama.embedding_length": 2048, "llama.expert_count": 4,
  "llama.expert_feed_forward_length": 4096,
});
let dataDir: string;
let modelPath: string;
const binaryName = process.platform === "win32" ? "llama-server.exe" : "llama-server";
function stage(version: string = CORE_VERSION, variant = "local-cuda", verified = true) {
  const versionDir = coreVersionDir(dataDir, version);
  const binary = join(versionDir, "data", "llamacpp", "backends", "b9001", variant, "build", "bin", binaryName);
  mkdirSync(dirname(binary), { recursive: true });
  writeFileSync(binary, "inert synthetic bytes, not a backend build");
  const coreData = "synthetic controller fixture";
  writeFileSync(coreBinary(dataDir, version), coreData);
  writeFileSync(join(versionDir, "verified.json"), JSON.stringify({
    version, sha256: createHash("sha256").update(coreData).digest("hex"),
  }));
  writeFileSync(join(versionDir, "backend.json"), JSON.stringify({
    coreVersion: version, provider: "llamacpp", binary,
    version: "b9001", backend: variant, ...(verified ? { placementBuild: installedPlacementBuild(binary) } : {}), installedAt: "2026-11-01T00:00:00Z",
  }));
}

beforeEach(() => {
  stubs.withCoreClient.mockReset();
  stubs.pending.mockReset();
  dataDir = mkdtempSync(join(tmpdir(), "w261-r2-"));
  modelPath = resolveModelFilePath(dataDir, model.id, model.filename);
  mkdirSync(dirname(modelPath), { recursive: true });
  writeFileSync(modelPath, syntheticHeader());
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline fixture, no listener"); }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(dataDir, { recursive: true, force: true });
});
function launch() {
  return startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 1024, totalMemMiB: 1024 }],
    throughputProbe: false,
  });
}
function client(id: string) {
  return {
    instanceId: id,
    snapshot: vi.fn(async () => ({ sessions: [] })),
    call: vi.fn(async (path: string, _body?: unknown, _opts?: { timeoutMs?: number }) => {
      if (path.endsWith("/load")) throw new Error("GPU allocation failed");
      return { cancelled: true };
    }),
  };
}
function loadCalls(...clients: ReturnType<typeof client>[]) {
  return clients.flatMap(c => c.call.mock.calls.filter(([path]) => path.endsWith("/load")));
}

it("requires evidence of the concrete backend apart from Core's controller receipt and the file location", () => {
  stage(CORE_VERSION, "macos-arm64", false);
  expect(cpuMoeBackendIdentity(dataDir)).toBeNull();
});

it("rejects a replaced build and a build declared for another OS", () => {
  stage();
  expect(cpuMoeBackendIdentity(dataDir)).toBeTruthy();
  const binary = join(coreVersionDir(dataDir, CORE_VERSION), "data", "llamacpp", "backends", "b9001", "local-cuda", "build", "bin", binaryName);
  writeFileSync(binary, "replacement");
  expect(cpuMoeBackendIdentity(dataDir)).toBeNull();
  stage(CORE_VERSION, process.platform === "darwin" ? "windows-x64" : "macos-arm64");
  expect(cpuMoeBackendIdentity(dataDir)).toBeNull();
});

it("does not submit an allocation fallback to a replaced Core instance at the same version and backend", async () => {
  stage();
  const first = client("owner-1");
  const second = client("owner-2");
  stubs.withCoreClient
    .mockImplementationOnce(async (_data, _version, fn) => fn(first))
    .mockImplementationOnce(async (_data, _version, fn) => fn(second));
  await expect(launch()).rejects.toThrow();
  expect(loadCalls(first)).toHaveLength(1);
  expect(loadCalls(second)).toHaveLength(0);
});

it("validates the captured backend sent to control after an A to B to A selection change", async () => {
  stage();
  const intended = cpuMoeBackendIdentity(dataDir)!;
  const altVersion = "0.16.0";
  stage(altVersion, "alternate-cuda");
  const active = join(coreRoot(dataDir), "active.json");
  writeFileSync(active, JSON.stringify({ version: altVersion }));
  stubs.pending.mockImplementationOnce(async () => { unlinkSync(active); });
  const alternate = client("alternate");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(alternate));
  await expect(loadCoreSession(dataDir, {
    role: "chat", modelId: model.id, modelPath, port, args: ["--n-cpu-moe", "3"],
    placement: { identity: intended, deadline: performance.now() + 10_000 },
  })).rejects.toThrow();
  expect(loadCalls(alternate)).toHaveLength(0);
});

it("uses the same decreasing HTTP deadline for both actual placement requests", async () => {
  stage();
  let time = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  owner.call.mockImplementation(async (path) => {
    if (!path.endsWith("/load")) return { cancelled: true };
    time += 6_000;
    throw new Error("GPU allocation failed");
  });
  await expect(launch()).rejects.toThrow("GPU allocation failed");
  const calls = loadCalls(owner);
  expect(calls.map(call => call[2]?.timeoutMs)).toEqual([240_000, 234_000]);
  expect((calls[0]?.[1] as any).overrides.extra_args).toContain("--n-cpu-moe");
  expect((calls[1]?.[1] as any).overrides.extra_args).not.toContain("--n-cpu-moe");
});

it("does not begin a new Core snapshot once the shared deadline elapses during retry setup", async () => {
  stage();
  let time = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  const owner = client("same-owner");
  const late = client("same-owner");
  stubs.withCoreClient
    .mockImplementationOnce(async (_data, _version, fn) => fn(owner))
    .mockImplementationOnce(async (_data, _version, fn) => { time = 241_001; return fn(late); });
  await expect(launch()).rejects.toMatchObject({ name: "TimeoutError" });
  expect(loadCalls(owner, late)).toHaveLength(1);
  expect(late.snapshot).not.toHaveBeenCalled();
});

it.each(["LOAD_TIMEOUT", "LOAD_CANCELLED"])("does not interpret a structured Core %s as a retryable allocation failure", async code => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const error = new CoreRequestError(500, "Failed to allocate GPU buffer while loading", code);
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) throw error;
    return { cancelled: true };
  });
  await expect(launch()).rejects.toBe(error);
  expect(loadCalls(owner)).toHaveLength(1);
});

it("does not change full SWA for a dense managed model when CPU MoE produces no placement", async () => {
  stage();
  const { gemma4Pairs } = await import("../catalog/gguf-metadata.fixtures.js");
  writeFileSync(modelPath, encodeSyntheticGguf(gemma4Pairs()));
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) throw new Error("end of offline fixture");
    return { cancelled: true };
  });
  function launchDense(cpuMoe: "off" | "auto") {
    return startDaemon({
      engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe,
      contextSize: 4096, swaFull: "auto",
      listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 48 * 1024, totalMemMiB: 48 * 1024 }],
      throughputProbe: false,
    });
  }
  await expect(launchDense("off")).rejects.toThrow("end of offline fixture");
  await expect(launchDense("auto")).rejects.toThrow("end of offline fixture");
  const values = loadCalls(owner).map(call => (call[1] as { overrides: { extra_args: string } }).overrides.extra_args);
  expect(values).toHaveLength(2);
  expect(values[0]).not.toContain("--n-cpu-moe");
  expect(values[1]).not.toContain("--n-cpu-moe");
  expect(values[1]).toEqual(values[0]);
});

it("preserves caller cancellation with auto placement even when the load reports allocation failure", async () => {
  stage();
  const controller = new AbortController();
  const owner = client("same-owner");
  const error = new Error("GPU allocation failed");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) { controller.abort(); throw error; }
    return { cancelled: true };
  });
  const result = startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 1024, totalMemMiB: 1024 }],
    throughputProbe: false, signal: controller.signal,
  });
  await expect(result).rejects.toBeDefined();
  expect(loadCalls(owner)).toHaveLength(1);
});

it.each(["structured", "run log"])("allows a fallback for an allocation failure evidenced by Core's %s", async source => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { appendFileSync } = await import("node:fs");
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const error = source === "structured"
    ? new CoreRequestError(500, "load failed", "OUT_OF_MEMORY")
    : new CoreRequestError(500, "Could not load model qwen-3.5-4b after fallback attempts.", "MODEL_LOAD_FAILED");
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) {
      if (source === "run log") appendFileSync(resolveLogFilePath(dataDir), "ggml_backend_cuda_buffer_type_alloc_buffer: cudaMalloc failed: out of memory\n");
      throw error;
    }
    return { cancelled: true };
  });
  await expect(launch()).rejects.toBe(error);
  const calls = loadCalls(owner);
  expect(calls).toHaveLength(2);
  expect((calls[1]?.[1] as { overrides: { extra_args: string } }).overrides.extra_args).not.toContain("--n-cpu-moe");
});
