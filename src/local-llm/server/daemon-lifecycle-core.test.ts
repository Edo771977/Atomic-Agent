import { installedPlacementBuild } from "../core/core-moe-backend.js";
import { createHash } from "node:crypto";
import { CoreRequestError } from "../core/core-client.js";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

/** Core's load, as the control contract answers it: a llama-server session on the requested port. */
const loadCoreSessionMock = vi.hoisted(() => vi.fn());
vi.mock("../core/core-sessions.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/core-sessions.js")>()),
  loadCoreSession: loadCoreSessionMock,
}));

import { resolveLogFilePath, resolveModelFilePath, resolvePidFilePath } from "../backend-paths.js";
import { getLocalModelDef } from "../catalog/models-catalog.js";
import { encodeSyntheticGguf } from "../catalog/gguf-metadata.fixtures.js";
import { CORE_VERSION, coreBinary, coreVersionDir } from "../core/core-state.js";
import { readThroughputRecord, startDaemon } from "./daemon-lifecycle.js";
import { describeServerFault } from "./server-fault.js";

const MODEL = "qwen-3.5-4b";
const HOST_BUILD = [process.platform, process.arch].join("-");

/** Core installed with a backend whose llama-server is `script`, and the model on disk. */
function stage(dataDir: string, script: string[]): { runs: string } {
  const binDir = join(coreVersionDir(dataDir, CORE_VERSION), "data", "llamacpp", "backends", "b9001", HOST_BUILD, "build", "bin");
  mkdirSync(binDir, { recursive: true });
  const bin = join(binDir, process.platform === "win32" ? "llama-server.exe" : "llama-server");
  const runs = join(dataDir, "runs");
  writeFileSync(runs, "");
  writeFileSync(bin, ["#!/bin/sh", `echo "core $*" >> '${runs}'`, ...script].join("\n"), { mode: 0o755 });
  writeFileSync(
    join(coreVersionDir(dataDir, CORE_VERSION), "backend.json"),
    JSON.stringify({ coreVersion: CORE_VERSION, provider: "llamacpp", version: "b9001", backend: HOST_BUILD, binary: bin, placementBuild: installedPlacementBuild(bin), installedAt: "2026-10-12T00:00:00.000Z" }),
  );
  const model = getLocalModelDef(MODEL);
  const modelPath = resolveModelFilePath(dataDir, model.id, model.filename);
  mkdirSync(dirname(modelPath), { recursive: true });
  writeFileSync(modelPath, "gguf", "utf-8");
  return { runs };
}

/** The session Core hands back: this process stands in for its llama-server, alive for the pid checks. */
function coreLoads(port: number): { loaded: () => boolean; args: () => readonly string[]; stop: () => void } {
  let loaded = false;
  let args: readonly string[] = [];
  loadCoreSessionMock.mockImplementation(async (_dataDir: string, opts: { args: readonly string[]; modelId: string; modelPath: string }) => {
    loaded = true;
    args = opts.args;
    return { pid: process.pid, port, model_id: opts.modelId, model_path: opts.modelPath, api_key: "core-session-key", is_embedding: false, provider: "llamacpp" };
  });
  return { loaded: () => loaded, args: () => args, stop: () => { loaded = false; } };
}

afterEach(() => {
  vi.unstubAllGlobals();
  loadCoreSessionMock.mockReset();
});

describe("startDaemon under Atomic Core", () => {
  it.each([false, true])("sends a pinned expert count only for a verified Core install (verified=%s)", async verified => {
    const dataDir = mkdtempSync(join(tmpdir(), "daemon-core-experts-"));
    const port = 19_315;
    try {
      stage(dataDir, []);
      const model = getLocalModelDef(MODEL);
      writeFileSync(resolveModelFilePath(dataDir, model.id, model.filename), encodeSyntheticGguf({
        "general.architecture": "llama", "llama.block_count": 8, "llama.embedding_length": 2048,
        "llama.expert_count": 4, "llama.expert_feed_forward_length": 4096,
      }));
      if (verified) {
        writeFileSync(coreBinary(dataDir, CORE_VERSION), "fixture");
        writeFileSync(join(coreVersionDir(dataDir, CORE_VERSION), "verified.json"),
          JSON.stringify({ version: CORE_VERSION, sha256: "a".repeat(64) }));
      }
      const core = coreLoads(port);
      vi.stubGlobal("fetch", vi.fn(async () => {
        if (!core.loaded()) throw new Error("ECONNREFUSED");
        return new Response("{}", { status: 200 });
      }));
      await startDaemon({ engine: "atomic-core", dataDir, modelId: MODEL, port, device: "CUDA0", cpuMoe: 3,
        listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 8192, totalMemMiB: 8192 }],
        throughputProbe: false });
      const args = core.args();
      if (verified) expect(args.slice(args.indexOf("--n-cpu-moe"), args.indexOf("--n-cpu-moe") + 2)).toEqual(["--n-cpu-moe", "3"]);
      else expect(args).not.toContain("--n-cpu-moe");
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("measures the session's speed with the session's key, then carries it over to the next start on Core's backend", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "daemon-core-speed-"));
    const port = 19_311;
    try {
      stage(dataDir, []);
      const core = coreLoads(port);
      const completions: Array<string | null> = [];
      vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        // Nothing answers on the port until Core has loaded the model.
        if (!core.loaded()) throw new Error("ECONNREFUSED");
        const auth = new Headers(init?.headers).get("authorization");
        if (String(url).endsWith("/slots")) return new Response(JSON.stringify([{ id: 0, is_processing: false }]), { status: 200 });
        if (String(url).endsWith("/completion")) {
          completions.push(auth);
          return new Response(JSON.stringify({ timings: { predicted_n: 64, predicted_per_second: 18.5 } }), { status: 200 });
        }
        return new Response("{}", { status: 404 });
      }));
      const first = await startDaemon({ engine: "atomic-core", dataDir, modelId: MODEL, port, device: "cpu" });
      expect(first.pid).toBe(process.pid);
      expect(first.tokensPerSecond).toBe(18.5);
      expect(completions).toEqual(["Bearer core-session-key"]);
      const record = readThroughputRecord(dataDir, process.pid);
      expect(record?.tokensPerSecond).toBe(18.5);
      expect(record?.measuredOn).toContain(`Atomic Core ${CORE_VERSION} · b9001`);

      // The model stopped (its pid file gone) and started again on the same backend.
      unlinkSync(resolvePidFilePath(dataDir));
      core.stop();
      const second = await startDaemon({ engine: "atomic-core", dataDir, modelId: MODEL, port, device: "cpu" });
      expect(second.tokensPerSecond).toBe(18.5);
      expect(completions).toHaveLength(1);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("leaves the speed unknown when asked not to probe", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "daemon-core-noprobe-"));
    const port = 19_312;
    try {
      stage(dataDir, []);
      const core = coreLoads(port);
      const fetchMock = vi.fn(async (_url: string) => {
        if (!core.loaded()) throw new Error("ECONNREFUSED");
        return new Response("{}", { status: 200 });
      });
      vi.stubGlobal("fetch", fetchMock);
      const result = await startDaemon({ engine: "atomic-core", dataDir, modelId: MODEL, port, device: "cpu", throughputProbe: false });
      expect(result.tokensPerSecond).toBeNull();
      expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/completion"))).toBe(false);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it("marks the run in the log Core writes its llama-server's output to, so only this run's out-of-memory is reported (ATO-335)", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "daemon-core-fault-"));
    const port = 19_314;
    try {
      stage(dataDir, []);
      const core = coreLoads(port);
      vi.stubGlobal("fetch", vi.fn(async () => {
        if (!core.loaded()) throw new Error("ECONNREFUSED");
        return new Response("{}", { status: 200 });
      }));
      // An earlier llama-server-engine run that ran out of memory.
      const log = resolveLogFilePath(dataDir);
      writeFileSync(log, "[atomic-agent] launch: model old\nggml_metal: kIOGPUCommandBufferCallbackErrorOutOfMemory\n");
      await startDaemon({ engine: "atomic-core", dataDir, modelId: MODEL, port, device: "cpu", throughputProbe: false });
      expect(describeServerFault(readFileSync(log, "utf-8"))).toBeNull();
      // Core appends its llama-server's output to this same log (the load's `logPath`).
      appendFileSync(log, "llama_decode: failed: kIOGPUCommandBufferCallbackErrorOutOfMemory\n");
      expect(describeServerFault(readFileSync(log, "utf-8"))?.summary).toMatch(/ran out of memory 1 time/);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")(
    "picks the device and fits the context from Core's own llama-server, asked once",
    async () => {
      const dataDir = mkdtempSync(join(tmpdir(), "daemon-core-device-"));
      const port = 19_313;
      try {
        const { runs } = stage(dataDir, ['echo "Available devices:"', 'echo "  CUDA0: NVIDIA GeForce RTX 4090 (24564 MiB, 23000 MiB free)"']);
        const core = coreLoads(port);
        vi.stubGlobal("fetch", vi.fn(async () => {
          if (!core.loaded()) throw new Error("ECONNREFUSED");
          return new Response("{}", { status: 200 });
        }));
        await startDaemon({ engine: "atomic-core", dataDir, modelId: MODEL, port, device: "auto", throughputProbe: false });
        const args = core.args();
        // The pick and the context fit read the same table: one run of Core's binary.
        expect(args[args.indexOf("--device") + 1]).toBe("CUDA0");
        expect(readFileSync(runs, "utf-8").split("\n").filter(Boolean)).toEqual(["core --list-devices"]);
      } finally {
        rmSync(dataDir, { recursive: true, force: true });
      }
    },
  );
});

function armMoe(dataDir: string, version: string = CORE_VERSION): void {
  const model = getLocalModelDef(MODEL);
  writeFileSync(resolveModelFilePath(dataDir, model.id, model.filename), encodeSyntheticGguf({
    "general.architecture": "llama", "llama.block_count": 8, "llama.embedding_length": 2048,
    "llama.expert_count": 4, "llama.expert_feed_forward_length": 4096,
  }));
  const payload = "inert synthetic Core bytes";
  writeFileSync(coreBinary(dataDir, version), payload);
  writeFileSync(join(coreVersionDir(dataDir, version), "verified.json"),
    JSON.stringify({ version, sha256: createHash("sha256").update(payload).digest("hex") }));
}
const startMoe = (dataDir: string, port: number, extra: Partial<Parameters<typeof startDaemon>[0]> = {}) => startDaemon({
  engine: "atomic-core", dataDir, modelId: MODEL, port, device: "CUDA0", cpuMoe: "auto",
  listDevices: async () => [{ id: "CUDA0", description: "NVIDIA GPU", freeMemMiB: 1024, totalMemMiB: 1024 }],
  throughputProbe: false, ...extra,
});
function healthFixture(core: ReturnType<typeof coreLoads>) {
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (!core.loaded()) throw new Error("ECONNREFUSED");
    return new Response("{}", { status: 200 });
  }));
}
it("honors explicit auto CPU MoE with a pinned context and known VRAM", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "review-w261-fixed-context-"));
  const port = 19_355;
  try {
    stage(dataDir, []); armMoe(dataDir);
    const core = coreLoads(port); healthFixture(core);
    const result = await startMoe(dataDir, port, { contextSize: 4096 });
    expect(result.contextSize).toBe(4096);
    expect(core.args()).toContain("--n-cpu-moe");
    expect(result.cpuMoeLayers).toBeGreaterThan(0);
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
it.each([
  ["transport deadline", new DOMException("synthetic transport deadline", "TimeoutError")],
  ["control authorization", new CoreRequestError(401, "synthetic control authorization")],
] as const)("avoids a second managed load after %s", async (_label, error) => {
  const dataDir = mkdtempSync(join(tmpdir(), "review-w261-no-retry-"));
  const port = 19_356;
  try {
    stage(dataDir, []); armMoe(dataDir);
    const core = coreLoads(port); healthFixture(core);
    loadCoreSessionMock.mockRejectedValueOnce(error);
    const settled = await startMoe(dataDir, port).then(() => null, (err: unknown) => err);
    expect(loadCoreSessionMock.mock.calls[0]?.[1].args).toContain("--n-cpu-moe");
    expect({ attempts: loadCoreSessionMock.mock.calls.length, preservedError: settled === error }).toEqual({ attempts: 1, preservedError: true });
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
it("retries a synthetic GPU allocation failure once and reports the flag-free load", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "review-w261-supported-retry-"));
  const port = 19_357;
  try {
    stage(dataDir, []); armMoe(dataDir);
    const core = coreLoads(port); healthFixture(core);
    loadCoreSessionMock.mockRejectedValueOnce(new Error("synthetic llama-server: failed to allocate CUDA0 buffer"));
    const result = await startMoe(dataDir, port);
    expect(loadCoreSessionMock).toHaveBeenCalledTimes(2);
    expect(loadCoreSessionMock.mock.calls[0]?.[1].args).toContain("--n-cpu-moe");
    expect(loadCoreSessionMock.mock.calls[1]?.[1].args).not.toContain("--n-cpu-moe");
    expect(result.cpuMoeLayers).toBe(0);
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
it("does not arm a backend outside the selected verified Core's folder", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "review-w261-managed-root-"));
  const foreign = mkdtempSync(join(tmpdir(), "review-w261-other-root-"));
  const port = 19_358;
  try {
    stage(dataDir, []); armMoe(dataDir);
    const record = join(coreVersionDir(dataDir, CORE_VERSION), "backend.json");
    const inertForeign = join(foreign, "inert-not-a-server.bin");
    writeFileSync(inertForeign, "no executable is started");
    writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, "utf8")), binary: inertForeign }));
    const core = coreLoads(port); healthFixture(core);
    const result = await startMoe(dataDir, port, { cpuMoe: 3 });
    expect(core.args()).not.toContain("--n-cpu-moe");
    expect(result.cpuMoeLayers).toBe(0);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(foreign, { recursive: true, force: true });
  }
});

it("does not carry an offload throughput sample into the flag-free fallback", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "review-w261-stale-speed-"));
  const port = 19_362;
  try {
    stage(dataDir, []);
    armMoe(dataDir);
    const core = coreLoads(port);
    const speeds = [18.5, 85];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (!core.loaded()) throw new Error("ECONNREFUSED");
      if (String(url).endsWith("/slots")) return Response.json([{ id: 0, is_processing: false }]);
      if (String(url).endsWith("/completion")) {
        return Response.json({ timings: { predicted_n: 64, predicted_per_second: speeds.shift() } });
      }
      return Response.json({});
    }));
    const first = await startMoe(dataDir, port, { cpuMoe: 3, throughputProbe: true });
    expect(first.cpuMoeLayers).toBe(3);
    expect(first.tokensPerSecond).toBe(18.5);
    unlinkSync(resolvePidFilePath(dataDir));
    core.stop();
    loadCoreSessionMock.mockRejectedValueOnce(new Error("GPU allocation failed"));
    const fallback = await startMoe(dataDir, port, { throughputProbe: true });
    expect(fallback.cpuMoeLayers).toBe(0);
    expect(core.args()).not.toContain("--n-cpu-moe");
    expect({
      returned: fallback.tokensPerSecond,
      stored: readThroughputRecord(dataDir, process.pid)?.tokensPerSecond,
      unusedFixtureSamples: speeds.length,
    }).toEqual({ returned: 85, stored: 85, unusedFixtureSamples: 0 });
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
it("never moves an allocation retry onto another active Core", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "review-w261-retry-core-"));
  const port = 19_363;
  const otherVersion = "0.16.0";
  try {
    stage(dataDir, []);
    armMoe(dataDir);
    const otherDir = coreVersionDir(dataDir, otherVersion);
    mkdirSync(otherDir, { recursive: true });
    const otherBackend = join(otherDir, "other-llama-server");
    writeFileSync(otherBackend, "inert synthetic alternate backend");
    writeFileSync(join(otherDir, "backend.json"), JSON.stringify({
      coreVersion: otherVersion,
      provider: "llamacpp",
      version: "b8000",
      backend: "win-cuda",
      binary: otherBackend,
      installedAt: "2026-10-12T00:00:00.000Z",
    }));
    armMoe(dataDir, otherVersion);
    const { readCoreBackend, coreRoot } = await import("../core/core-state.js");
    const observed: Array<string | undefined> = [];
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNREFUSED"); }));
    loadCoreSessionMock.mockImplementation(async (dir: string) => {
      observed.push(readCoreBackend(dir)?.coreVersion);
      if (observed.length === 1) {
        writeFileSync(join(coreRoot(dir), "active.json"), JSON.stringify({ version: otherVersion }));
      }
      throw new Error("synthetic GPU allocation failed");
    });
    await expect(startMoe(dataDir, port)).rejects.toThrow("GPU allocation failed");
    expect(loadCoreSessionMock.mock.calls[0]?.[1].args).toContain("--n-cpu-moe");
    expect(observed).toEqual([CORE_VERSION]);
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});
