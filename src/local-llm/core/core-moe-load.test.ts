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

const stubs = vi.hoisted(() => ({ withCoreClient: vi.fn(), pending: vi.fn(), connect: vi.fn() }));
vi.mock("./core-client.js", async (original) => ({
  ...await original<typeof import("./core-client.js")>(),
  withCoreClient: stubs.withCoreClient, connectCore: stubs.connect,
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
  stubs.connect.mockReset();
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
    call: vi.fn(async (path: string, _body?: unknown, _opts?: { timeoutMs?: number }): Promise<unknown> => {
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
it("does not use output written before the current load was submitted as evidence for retry", async () => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { appendFileSync } = await import("node:fs");
  const owner = client("same-owner");
  const log = resolveLogFilePath(dataDir);
  stubs.pending.mockImplementationOnce(async () => {
    appendFileSync(log, "ggml_backend_cuda_buffer_type_alloc_buffer: cudaMalloc failed: out of memory\n");
  });
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const error = new CoreRequestError(500, "Could not load model after fallback attempts", "MODEL_LOAD_FAILED");
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) throw error;
    return { cancelled: true };
  });
  await expect(launch()).rejects.toBe(error);
  expect(loadCalls(owner)).toHaveLength(1);
});

it("does not use a previous run's OOM already on disk to retry a generic load failure", async () => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  writeFileSync(resolveLogFilePath(dataDir), "ggml_backend_cuda_buffer_type_alloc_buffer: cudaMalloc failed: out of memory\n");
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const error = new CoreRequestError(500, "Could not load model after fallback attempts", "MODEL_LOAD_FAILED");
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) throw error;
    return { cancelled: true };
  });
  await expect(launch()).rejects.toBe(error);
  expect(loadCalls(owner)).toHaveLength(1);
});

it("uses the current Vulkan log's allocation signature for a generic MODEL_LOAD_FAILED", async () => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { appendFileSync } = await import("node:fs");
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const error = new CoreRequestError(500, "Could not load model after fallback attempts", "MODEL_LOAD_FAILED");
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) {
      appendFileSync(resolveLogFilePath(dataDir), "ggml_vulkan: vk::Device::allocateMemory: ErrorOutOfDeviceMemory\n");
      throw error;
    }
    return { cancelled: true };
  });
  await expect(launch()).rejects.toBe(error);
  expect(loadCalls(owner)).toHaveLength(2);
});


it("reuses the initial port and device preparation when retrying without placement", async () => {
  stage();
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const listDevices = vi.fn(async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 1024, totalMemMiB: 1024 }]);
  await expect(startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    listDevices, throughputProbe: false,
  })).rejects.toThrow("GPU allocation failed");
  expect(loadCalls(owner)).toHaveLength(2);
  expect(listDevices).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("reports an unload failure after abort and leaves the new session recoverable", async () => {
  stage();
  const { coreSessionPath, readCoreJson } = await import("./core-state.js");
  const caller = new AbortController();
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const created = {
    pid: process.pid, port, model_id: model.id, model_path: modelPath, is_embedding: false,
    api_key: "synthetic-session-key", provider: "llamacpp", pidStartTimeMs: 42,
  };
  owner.snapshot
    .mockResolvedValueOnce({ sessions: [] })
    .mockResolvedValue({ sessions: [created] } as never);
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/load")) { caller.abort(); return { session: created, created: true }; }
    if (path.endsWith("/unload")) return { success: false };
    return { cancelled: true };
  });
  const result = await loadCoreSession(dataDir, {
    role: "chat", modelId: model.id, modelPath, port, args: ["--n-cpu-moe", "3"], signal: caller.signal,
    placement: { identity: cpuMoeBackendIdentity(dataDir)!, deadline: performance.now() + 10_000 },
  }).then(() => null, (err: unknown) => err);
  expect(owner.snapshot.mock.calls).toHaveLength(2);
  expect(owner.call.mock.calls.filter(([path]) => path.endsWith("/unload"))).toHaveLength(1);
  expect(readCoreJson(coreSessionPath(dataDir, "chat"))).toMatchObject({ instanceId: "same-owner", pid: process.pid });
  expect(result).toHaveProperty("message", expect.stringContaining("Retry Stop models"));
});

it("does not use an expired preparation signal for cancellation, reconciliation or unload", async () => {
  stage();
  const { CoreControlClient } = await import("./core-client.js");
  const { coreSessionPath, readCoreJson } = await import("./core-state.js");
  let loads = 0;
  let snapshotCount = 0;
  const cleanupSignals: Array<boolean | undefined> = [];
  let preparationSignal: AbortSignal | undefined;
  const created = {
    pid: process.pid, port, model_id: model.id, model_path: modelPath, is_embedding: false,
    api_key: "synthetic-session-key", provider: "llamacpp", pidStartTimeMs: 42,
  };
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/snapshot")) {
      const sessionExists = ++snapshotCount > 1;
      if (sessionExists) cleanupSignals.push(init?.signal?.aborted);
      return Response.json({ sessions: sessionExists ? [created] : [], instance_id: "same-owner", version: CORE_VERSION, protocol: 2, owner_scope: "cli" });
    }
    if (url.endsWith("/load")) {
      loads++;
      await new Promise<void>(resolve => preparationSignal?.addEventListener("abort", () => resolve(), { once: true }));
      throw new DOMException("synthetic transport deadline", "TimeoutError");
    }
    cleanupSignals.push(init?.signal?.aborted);
    if (url.endsWith("/load/cancel")) return Response.json({ cancelled: false });
    if (url.endsWith("/unload")) return Response.json({ success: false });
    throw new Error("unexpected local fixture route");
  });
  const owner = new CoreControlClient("http://127.0.0.1:19999", "synthetic-control-key", CORE_VERSION, "same-owner", request as typeof fetch);
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn, signal) => {
    preparationSignal = signal;
    return fn(owner);
  });
  const result = loadCoreSession(dataDir, {
    role: "chat", modelId: model.id, modelPath, port, args: ["--n-cpu-moe", "3"],
    placement: { identity: cpuMoeBackendIdentity(dataDir)!, deadline: performance.now() + 300 },
  });
  await expect(result).rejects.toThrow("Retry Stop models");
  expect(loads).toBe(1);
  expect(preparationSignal?.aborted).toBe(true);
  expect(cleanupSignals).toEqual([false, false, false]);
  expect(readCoreJson(coreSessionPath(dataDir, "chat"))).toMatchObject({ instanceId: "same-owner", pid: process.pid });
});

it("does not display an out-of-memory fault from the failed placement after a healthy fallback", async () => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { describeServerFault } = await import("../server/server-fault.js");
  const { appendFileSync, readFileSync } = await import("node:fs");
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  const created = {
    pid: process.pid, port, model_id: model.id, model_path: modelPath, is_embedding: false,
    api_key: "synthetic-session-key", provider: "llamacpp", pidStartTimeMs: 42,
  };
  let attempts = 0;
  owner.call.mockImplementation(async path => {
    if (!path.endsWith("/load")) return { cancelled: true };
    if (++attempts === 1) {
      appendFileSync(resolveLogFilePath(dataDir), "cudaMalloc failed: out of memory\n");
      throw new CoreRequestError(500, "load failed", "MODEL_LOAD_FAILED");
    }
    appendFileSync(resolveLogFilePath(dataDir), "server initialized successfully\n");
    return { session: created, created: true };
  });
  const result = await startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    contextSize: 4096,
    listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 1024, totalMemMiB: 1024 }],
    throughputProbe: false,
  });
  expect(attempts).toBe(2);
  expect(result.cpuMoeLayers).toBe(0);
  expect(describeServerFault(readFileSync(resolveLogFilePath(dataDir), "utf8"))).toBeNull();
});

it("keeps the flag off after the permitted fallback if the legacy context shrink is needed", async () => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { appendFileSync } = await import("node:fs");
  const owner = client("same-owner");
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(owner));
  stubs.connect.mockResolvedValue(owner);
  const successful = {
    pid: process.pid, port, model_id: model.id, model_path: modelPath, is_embedding: false,
    api_key: "synthetic-session-key", provider: "llamacpp", pidStartTimeMs: 42,
  };
  let live = false;
  owner.snapshot.mockImplementation(async () => ({ instance_id: owner.instanceId, sessions: live ? [successful] : [] } as never));
  const flags: boolean[] = [];
  const budgets: number[] = [];
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  owner.call.mockImplementation(async (path, body, options) => {
    if (path.endsWith("/unload")) { live = false; return { success: true }; }
    if (!path.endsWith("/load")) return { cancelled: true };
    const flag = (body as { overrides: { extra_args: string } }).overrides.extra_args.includes("--n-cpu-moe");
    flags.push(flag);
    budgets.push(options!.timeoutMs!);
    now += 1000;
    if (flag) throw new CoreRequestError(507, "load failed", "OUT_OF_MEMORY");
    if (flags.length === 2) appendFileSync(resolveLogFilePath(dataDir), "load_tensors: offloaded 6/8 layers to GPU\n");
    live = true;
    return { session: successful, created: true };
  });
  const result = await startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 5400, totalMemMiB: 5400 }],
    throughputProbe: false,
  });
  expect(result.contextSize).toBe(32768);
  expect(flags).toEqual([true, false, false]);
  expect(budgets).toEqual([240_000, 239_000, 238_000]);
});
it.each(["before unload deadline", "changed instance after unload"])("keeps resize within the same load contract when %s", async scenario => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { coreSessionPath, readCoreJson } = await import("./core-state.js");
  const { appendFileSync } = await import("node:fs");
  const owner = client("same-owner");
  const replacement = client("replacement-owner");
  let connections = 0;
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(++connections <= 2 ? owner : replacement));
  const created = {
    pid: process.pid, port, model_id: model.id, model_path: modelPath, is_embedding: false,
    api_key: "synthetic-session-key", provider: "llamacpp", pidStartTimeMs: 42, generation: "fixture-load",
  };
  let live: typeof created | null = null;
  let requests = 0;
  const unloadTimes: number[] = [];
  owner.snapshot.mockImplementation(async () => ({ instance_id: "same-owner", sessions: live ? [live] : [] } as never));
  stubs.connect.mockImplementation(async () => {
    if (scenario === "before unload deadline") now = 241_001;
    return owner;
  });
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/unload")) {
      unloadTimes.push(now);
      live = null;
      return { success: true };
    }
    if (!path.endsWith("/load")) return { cancelled: true };
    if (++requests === 1) {
      now = 2000;
      throw new CoreRequestError(507, "load failed", "OUT_OF_MEMORY");
    }
    now = scenario === "before unload deadline" ? 240_995 : 3000;
    appendFileSync(resolveLogFilePath(dataDir), "load_tensors: offloaded 6/8 layers to GPU\n");
    live = created;
    return { session: created, created: true };
  });
  const result = await startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 5400, totalMemMiB: 5400 }],
    throughputProbe: false,
  }).then(value => ({ value }), (error: unknown) => ({ error }));
  expect(requests).toBe(2);
  expect(loadCalls(replacement)).toHaveLength(0);
  if (scenario === "before unload deadline") {
    const outcome = "error" in result && result.error instanceof Error ? result.error.name : "ready";
    expect({ unloadTimes, stillOwned: readCoreJson(coreSessionPath(dataDir, "chat")), outcome })
      .toMatchObject({ unloadTimes: [], stillOwned: { instanceId: "same-owner" }, outcome: "ready" });
  } else {
    expect(unloadTimes).toEqual([3000]);
    expect(result).toMatchObject({ error: { message: expect.stringContaining("instance changed") } });
  }
});

it.each(["caller cancels during connection", "replacement Core returns an empty snapshot", "same Core omits its session"])("preserves the ready session when %s", async scenario => {
  stage();
  const { CoreRequestError } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { coreSessionPath, readCoreJson } = await import("./core-state.js");
  const { appendFileSync } = await import("node:fs");
  const owner = client("same-owner");
  const replacement = client(scenario === "same Core omits its session" ? "same-owner" : "replacement-owner");
  replacement.snapshot.mockResolvedValue({ instance_id: replacement.instanceId, sessions: [] } as never);
  const controller = new AbortController();
  const cancellation = new Error("cancel optional resize fixture");
  let connections = 0;
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn) => fn(++connections <= 2 ? owner : replacement));
  const created = {
    pid: process.pid, port, model_id: model.id, model_path: modelPath, is_embedding: false,
    api_key: "synthetic-session-key", provider: "llamacpp", pidStartTimeMs: 42, generation: "fixture-load",
  };
  let live: typeof created | null = null;
  let loads = 0;
  let unloads = 0;
  owner.snapshot.mockImplementation(async () => ({ instance_id: "same-owner", sessions: live ? [live] : [] } as never));
  stubs.connect.mockImplementation(async () => {
    if (scenario === "caller cancels during connection") {
      controller.abort(cancellation);
      return owner;
    }
    return replacement;
  });
  owner.call.mockImplementation(async path => {
    if (path.endsWith("/unload")) {
      unloads++;
      live = null;
      return { success: true };
    }
    if (!path.endsWith("/load")) return { cancelled: true };
    if (++loads === 1) throw new CoreRequestError(507, "load failed", "OUT_OF_MEMORY");
    appendFileSync(resolveLogFilePath(dataDir), "load_tensors: offloaded 6/8 layers to GPU\n");
    live = created;
    return { session: created, created: true };
  });
  const result = await startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 5400, totalMemMiB: 5400 }],
    throughputProbe: false, signal: controller.signal,
  }).then(value => ({ value }), (error: unknown) => ({ error }));
  if (scenario === "caller cancels during connection") expect(result).toEqual({ error: cancellation });
  else expect(result).toHaveProperty("error");
  expect(loads).toBe(2);
  expect(loadCalls(replacement)).toHaveLength(0);
  expect({
    unloads,
    live: live !== null,
    record: readCoreJson(coreSessionPath(dataDir, "chat")),
    error: "error" in result && result.error instanceof Error ? result.error.message : null,
  }).toMatchObject({
    unloads: 0, live: true, record: { instanceId: "same-owner", generation: "fixture-load" },
  });
});

it("rejects an optional resize without a local ownership record while its budget is live", async () => {
  stage();
  const { stopCoreSession } = await import("./core-sessions.js");
  await expect(stopCoreSession(dataDir, "chat", {
    resize: { deadline: performance.now() + 1000, pid: process.pid, instanceId: "same-owner" },
  })).rejects.toThrow(/Core session changed|cannot verify/i);
  expect(stubs.connect).not.toHaveBeenCalled();
});

it("keeps a ready model while rejecting cancellation during the second load lease release", async () => {
  stage();
  const { CoreRequestError, withCoreLease } = await import("./core-client.js");
  const { resolveLogFilePath } = await import("../backend-paths.js");
  const { coreSessionPath, readCoreJson } = await import("./core-state.js");
  const { appendFileSync } = await import("node:fs");
  const owner = client("same-owner");
  const controller = new AbortController();
  const reason = new Error("cancel during completed load lease release");
  let loads = 0;
  let unloads = 0;
  stubs.withCoreClient.mockImplementation(async (_data, _version, fn, signal) => withCoreLease(owner as never, fn, signal));
  const created = {
    pid: process.pid, port, model_id: model.id, model_path: modelPath, is_embedding: false,
    api_key: "synthetic-session-key", provider: "llamacpp", pidStartTimeMs: 42, generation: "fixture-load",
  };
  owner.call.mockImplementation(async path => {
    if (path === "/clients") return { client: { id: "fixture-lease" }, heartbeat_interval_ms: 60_000 };
    if (path === "/clients/fixture-lease") {
      if (loads === 2) controller.abort(reason);
      return {};
    }
    if (path.endsWith("/unload")) { unloads++; return { success: true }; }
    if (!path.endsWith("/load")) return { cancelled: true };
    if (++loads === 1) throw new CoreRequestError(507, "load failed", "OUT_OF_MEMORY");
    appendFileSync(resolveLogFilePath(dataDir), "load_tensors: offloaded 6/8 layers to GPU\n");
    return { session: created, created: true };
  });
  const result = await startDaemon({
    engine: "atomic-core", dataDir, modelId: model.id, port, device: "CUDA0", cpuMoe: "auto",
    listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 5400, totalMemMiB: 5400 }],
    throughputProbe: false, signal: controller.signal,
  }).then(value => ({ value }), (error: unknown) => ({ error }));
  expect(loads).toBe(2);
  expect(unloads).toBe(0);
  expect(readCoreJson(coreSessionPath(dataDir, "chat"))).toMatchObject({
    instanceId: "same-owner", generation: "fixture-load",
  });
  expect(result).toEqual({ error: reason });
});
