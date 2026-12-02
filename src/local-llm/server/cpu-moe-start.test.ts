import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLogFilePath, resolveModelFilePath } from "../backend-paths.js";
import { stagePlacementBackend } from "../core/core-moe-backend.fixtures.js";
import type { loadCoreSession } from "../core/core-sessions.js";

const load = vi.hoisted(() => vi.fn<typeof loadCoreSession>());
vi.mock("../core/core-sessions.js", async original => ({
  ...await original<typeof import("../core/core-sessions.js")>(), loadCoreSession: load,
}));
import { encodeSyntheticGguf, qwen36_35bA3bPairs } from "../catalog/gguf-metadata.fixtures.js";
import { getLocalModelDef } from "../catalog/models-catalog.js";
import * as metadata from "../catalog/gguf-metadata.js";
import * as placement from "./cpu-moe.js";
import { CPU_MOE_AUTO_CONTEXT } from "./cpu-moe-context.js";
import { startDaemon, type DaemonStartOptions } from "./daemon-lifecycle.js";

/**
 * ATO-2455 seam: the MoE window refit on the default start path
 * (`startDaemon`, `cpuMoe: "auto"`), with a staged Core receipt and injected device table
 * and load response. Qwen 3.6 35B-A3B (22.4 GB) on an 8 GB card.
 */

const MODEL_ID = "qwen-3.6-35b-a3b";
const REFIT_NOTE = "fitted with experts in RAM (cpu-moe)";

/** Qwen 3.6 35B-A3B's published expert shape on top of its attention layout. */
function moePairs() {
  return {
    ...qwen36_35bA3bPairs(),
    "qwen35.expert_count": 256,
    "qwen35.expert_used_count": 8,
    "qwen35.expert_feed_forward_length": 512,
  };
}

function stage(dataDir: string): void {
  stagePlacementBackend(dataDir);
  const model = getLocalModelDef(MODEL_ID);
  const modelPath = resolveModelFilePath(dataDir, model.id, model.filename);
  mkdirSync(dirname(modelPath), { recursive: true });
  writeFileSync(modelPath, encodeSyntheticGguf(moePairs()));
}

function arg(flag: string, attempt = 0): string | undefined {
  const args = load.mock.calls[attempt]![1].args;
  const at = args.indexOf(flag);
  return at < 0 ? undefined : args[at + 1];
}

async function startOn8gbCard(extra: Partial<DaemonStartOptions>): Promise<{ log: string }> {
  const dataDir = mkdtempSync(`${tmpdir()}/atomic-daemon-cpu-moe-`);
  try {
    stage(dataDir);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline fixture, no listener"); }));
    load.mockResolvedValue({ pid: 7001, api_key: "fixture" } as Awaited<ReturnType<typeof loadCoreSession>>);
    await startDaemon({
      dataDir, engine: "atomic-core", freeRamBytes: () => 32e9,
      listDevices: async () => [{ id: "CUDA0", description: "NVIDIA RTX 4060", totalMemMiB: 8188, freeMemMiB: 7800 }],
      modelId: MODEL_ID,
      port: 19071,
      parallel: 1,
      throughputProbe: false,
      ...extra,
    });
    return { log: readFileSync(resolveLogFilePath(dataDir), "utf-8") };
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
}

describe("startDaemon: the MoE window refit (ATO-2455)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    load.mockReset();
  });

  it("fits the auto window again with experts in RAM: 65,536 tokens and --n-cpu-moe", async () => {
    const { log } = await startOn8gbCard({ cpuMoe: "auto" });
    expect(arg("--ctx-size")).toBe(String(CPU_MOE_AUTO_CONTEXT));
    expect(Number(arg("--n-cpu-moe"))).toBeGreaterThan(0);
    expect(log).toContain(REFIT_NOTE);
  });

  it("keeps the first fit for a pinned layer count", async () => {
    const { log } = await startOn8gbCard({ cpuMoe: 16 });
    expect(arg("--ctx-size")).toBe("32768");
    expect(arg("--n-cpu-moe")).toBe("16");
    expect(log).not.toContain(REFIT_NOTE);
  });

  it("keeps a window the operator set", async () => {
    const { log } = await startOn8gbCard({ cpuMoe: "auto", contextSize: 32_768 });
    expect(arg("--ctx-size")).toBe("32768");
    expect(log).not.toContain(REFIT_NOTE);
  });
  it("uses the original window and original placement deadline on an unflagged fallback", async () => {
    load.mockRejectedValueOnce(new Error("GPU allocation failed"));
    await startOn8gbCard({ cpuMoe: "auto" });
    expect(arg("--ctx-size")).toBe("65536");
    expect(arg("--ctx-size", 1)).toBe("32768");
    expect(arg("--n-cpu-moe", 1)).toBeUndefined();
    expect(load.mock.calls[1]![1].placement).toBe(load.mock.calls[0]![1].placement);
  });

  it("keeps the original window and omits the flag when host RAM is busy", async () => {
    await startOn8gbCard({ cpuMoe: "auto", freeRamBytes: () => 2e9 });
    expect(arg("--ctx-size")).toBe("32768");
    expect(arg("--n-cpu-moe")).toBeUndefined();
  });

  it.each([
    { expertBytes: 460e6, context: "65536", layers: "40" },
    { expertBytes: 450e6, context: "32768", layers: "39" },
  ])("prices the expanded slot reserve before accepting a refit ($expertBytes bytes/layer)", async ({ expertBytes, context, layers }) => {
    vi.spyOn(metadata, "kvLayoutSourceFromMetadata").mockReturnValue({
      blockCount: 40, headCountKv: 4, keyLength: 128, valueLength: 128, fullAttentionInterval: 4,
    });
    vi.spyOn(metadata, "vocabSizeFromMetadata").mockReturnValue(152064);
    vi.spyOn(metadata, "recurrentStateBytesPerSequence").mockReturnValue(640 * 1024 ** 2);
    vi.spyOn(placement, "moeShapeFromMetadata").mockReturnValue({
      blockCount: 40, leadingDenseLayers: 0, expertCount: 32, expertBytesPerLayer: expertBytes,
    });
    await startOn8gbCard({ cpuMoe: "auto", parallel: "auto",
      listDevices: async () => [{ id: "CUDA0", description: "NVIDIA RTX", totalMemMiB: 16000, freeMemMiB: 7500 }],
    });
    expect(arg("--ctx-size")).toBe(context);
    expect(arg("--n-cpu-moe")).toBe(layers);
  });

});
