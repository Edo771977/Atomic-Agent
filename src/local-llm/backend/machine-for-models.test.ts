import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stagePlacementBackend } from "../core/core-moe-backend.fixtures.js";
import * as config from "../../config/index.js";
import { probeConfiguredMachine } from "../model-upgrade-runner.js";
import { decideModelUpgrade, recommendModelTiers } from "../catalog/model-upgrade.js";
import { quantFitFor } from "../catalog/quant-fit.js";
import { describe, expect, it, vi } from "vitest";

import { probeMachineForModels } from "./machine-for-models.js";

const GB = 1_000_000_000;
const seams = {
  dataDir: "/nowhere/models",
  freeDiskBytes: async () => 200 * GB,
  totalRamBytes: 32 * GB,
};

describe("probeMachineForModels", () => {
  it("uses unified memory on a Mac and never spawns the engine", async () => {
    let asked = false;
    const m = await probeMachineForModels({
      ...seams,
      platform: "darwin",
      cpuModel: "Apple M2 Pro",
      listDevices: async () => {
        asked = true;
        return { devices: [], error: null };
      },
    });
    expect(asked).toBe(false);
    expect(m).toEqual({
      ramGb: 30,
      gpuBudgetGb: 24,
      freeDiskGb: 200,
      cpuOnly: false,
      bandwidth: { gpuGbPerSec: 200, ramGbPerSec: 200, unified: true },
    });
  });

  it("reports RAM as the machine is sold: a 16 GB Mac is 16, not 17 (ATO-1442)", async () => {
    const m = await probeMachineForModels({
      ...seams,
      totalRamBytes: 16 * 1024 ** 3,
      platform: "darwin",
    });
    expect(m.ramGb).toBe(16);
  });

  it("reads the discrete GPU from the engine's device list", async () => {
    const m = await probeMachineForModels({
      ...seams,
      platform: "win32",
      listDevices: async () => ({
        devices: [{ id: "CUDA0", description: "NVIDIA GeForce RTX 4070", totalMemMiB: 12_282, freeMemMiB: 11_000 }],
        error: null,
      }),
    });
    expect(m.cpuOnly).toBe(false);
    expect(m.gpuBudgetGb).toBeCloseTo((12_282 * 1024 * 1024) / GB, 3);
    // ATO-450: the card's name sets the bandwidth the speed forecast uses.
    expect(m.bandwidth).toEqual({ gpuGbPerSec: 504, ramGbPerSec: 50, unified: false });
  });

  it("calls a machine with no device CPU-only", async () => {
    const m = await probeMachineForModels({
      ...seams,
      platform: "linux",
      listDevices: async () => ({ devices: [], error: null }),
    });
    expect(m).toMatchObject({ gpuBudgetGb: null, cpuOnly: true });
    expect(m.bandwidth).toEqual({ gpuGbPerSec: null, ramGbPerSec: 50, unified: false });
  });

  it("asks nvidia-smi when the engine is not installed yet", async () => {
    const m = await probeMachineForModels({
      ...seams,
      platform: "win32",
      listDevices: async () => ({ devices: [], error: "not installed" }),
      nvidiaVramMiB: async () => 8192,
    });
    expect(m.bandwidth?.gpuGbPerSec).toBe(250);
    expect(m.cpuOnly).toBe(false);
    expect(m.gpuBudgetGb).toBeCloseTo((8192 * 1024 * 1024) / GB, 3);
  });

  it("leaves the GPU unknown, not absent, when nothing answers", async () => {
    const m = await probeMachineForModels({
      ...seams,
      platform: "linux",
      listDevices: async () => ({ devices: [], error: "not installed" }),
      nvidiaVramMiB: async () => null,
    });
    expect(m).toMatchObject({ gpuBudgetGb: null, cpuOnly: false });
  });

  it("honours a CPU-forced device without probing", async () => {
    const m = await probeMachineForModels({
      ...seams,
      platform: "linux",
      configuredDevice: "cpu",
      listDevices: async () => {
        throw new Error("should not be asked");
      },
    });
    expect(m).toMatchObject({ cpuOnly: true, gpuBudgetGb: null });
  });

  it("reports an unknown disk as null", async () => {
    const m = await probeMachineForModels({
      ...seams,
      platform: "darwin",
      freeDiskBytes: async () => null,
    });
    expect(m.freeDiskGb).toBeNull();
  });
});

it("ties live memory to the selected device and the same attested backend across the probe", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "moe-memory-"));
  const devices = [
    { id: "CUDA0", description: "NVIDIA RTX 4080", freeMemMiB: 14000, totalMemMiB: 16000 },
    { id: "CUDA1", description: "NVIDIA RTX 4060", freeMemMiB: 3000, totalMemMiB: 8000 },
  ];
  const options = { ...seams, dataDir, engine: "atomic-core" as const, measureExpertMemory: true,
    platform: "linux" as const, configuredDevice: "CUDA1", freeRamBytes: 9 * GB,
    listDevices: async () => ({ devices, error: null }),
  };
  try {
    expect((await probeMachineForModels(options)).expertMemory).toBeUndefined();
    stagePlacementBackend(dataDir);
    expect((await probeMachineForModels(options)).expertMemory).toEqual({ ramGb: 9, gpuGb: 3000 * 1024 ** 2 / GB });
    expect((await probeMachineForModels({ ...options, measureExpertMemory: false })).expertMemory).toBeUndefined();
    const changed = await probeMachineForModels({ ...options, listDevices: async () => {
      stagePlacementBackend(dataDir, undefined, "another-cuda");
      return { devices, error: null };
    } });
    expect(changed.expertMemory).toBeUndefined();
  } finally { rmSync(dataDir, { recursive: true, force: true }); }
});

it("recommends expert placement only on the device the configured launch selects", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "moe-tensor-split-"));
  const devices = [
    { id: "CUDA0", description: "NVIDIA RTX 4080", totalMemMiB: 16000, freeMemMiB: 8000 },
    { id: "CUDA1", description: "NVIDIA RTX 4060", totalMemMiB: 8000, freeMemMiB: 7500 },
  ];
  const listDevices = vi.fn(async () => ({ devices, error: null }));
  const base = config.getConfig();
  const configured = vi.spyOn(config, "getConfig");
  async function measure(device: string, tensorSplit: number[]) {
    configured.mockReturnValue({ ...base, paths: { ...base.paths, localModelsDataDir: dataDir },
      localModels: { ...base.localModels, mode: "managed", managed: { ...base.localModels.managed,
        engine: "atomic-core", cpuMoe: "auto", device, tensorSplit } },
    });
    return probeConfiguredMachine(input => probeMachineForModels({
      ...input, platform: "linux", freeRamBytes: 32 * GB, totalRamBytes: 32 * GB,
      freeDiskBytes: async () => 200 * GB, listDevices,
    }));
  }
  try {
    stagePlacementBackend(dataDir);
    const multi = await measure("auto", [1, 1]);
    expect(multi.expertMemory).toBeUndefined();
    expect(quantFitFor(22.4, multi, 3 / 35).placement).not.toBe("split");
    const single = await measure("auto", []);
    expect(single.expertMemory?.gpuGb).toBe(8000 * 1024 ** 2 / GB);
    expect(quantFitFor(22.4, single, 3 / 35).placement).toBe("split");
    expect((await measure("CUDA1", [1, 1])).expertMemory?.gpuGb).toBe(7500 * 1024 ** 2 / GB);
    expect((await measure("CUDA0,CUDA1", [1, 1])).expertMemory).toBeUndefined();
    expect(listDevices).toHaveBeenCalledTimes(4);
  } finally { configured.mockRestore(); rmSync(dataDir, { recursive: true, force: true }); }
});

it.each([undefined, "off", "auto"] as const)("retains the ordinary recommendation and upgrade under tensor split (cpuMoe=%s)", async cpuMoe => {
  const devices = [
    { id: "CUDA0", description: "NVIDIA RTX 4080", totalMemMiB: 16000, freeMemMiB: 8000 },
    { id: "CUDA1", description: "NVIDIA RTX 4060", totalMemMiB: 8000, freeMemMiB: 7500 },
  ];
  const base = config.getConfig();
  const configured = vi.spyOn(config, "getConfig");
  const dataDir = mkdtempSync(join(tmpdir(), "moe-upgrade-"));
  try {
    stagePlacementBackend(dataDir);
    configured.mockReturnValue({ ...base, paths: { ...base.paths, localModelsDataDir: dataDir },
      localModels: { ...base.localModels, mode: "managed", managed: { ...base.localModels.managed,
        engine: "atomic-core", cpuMoe, device: "auto", tensorSplit: [1, 1] } },
    });
    const machine = await probeConfiguredMachine(input => probeMachineForModels({
      ...input, platform: "linux", freeRamBytes: 32 * GB, totalRamBytes: 64 * 1024 ** 3,
      freeDiskBytes: async () => 200 * GB, listDevices: async () => ({ devices, error: null }),
    }));
    expect(machine.expertMemory).toBeUndefined();
    expect(recommendModelTiers(machine, { expertsInRam: true }).quality?.id).toBe("gemma-4-26b-a4b");
    expect(decideModelUpgrade({ machine, activeModelId: null, downloadedIds: [], managed: true, cloudActive: false }))
      .toMatchObject({ action: "download", model: { id: "gemma-4-26b-a4b", fileSizeGb: 14.25 } });
    expect(machine.gpuBudgetGb).toBe(16.777216);
  } finally { configured.mockRestore(); rmSync(dataDir, { recursive: true, force: true }); }
});
