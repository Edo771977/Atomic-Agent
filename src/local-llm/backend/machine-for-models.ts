/**
 * ATO-1043 — the IO half of the model recommendation: what this machine
 * has, read once. The decision itself is pure (`model-upgrade.ts`).
 *
 * - RAM: `os.totalmem()`, in GB as the machine is sold (`marketedRamGb`, ATO-1442).
 * - GPU memory: unified memory on macOS (no spawn); elsewhere the
 *   engine's `--list-devices` (`probeManagedDevices`), and `nvidia-smi`
 *   when the engine is not installed yet, which is exactly the first
 *   launch this feature runs on.
 * - Free disk: `statfs` of the models folder (or the nearest parent that
 *   exists, since a fresh install has no models folder yet).
 */

import { statfs } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { cpus, freemem, totalmem } from "node:os";

import type { MachineForModels } from "../catalog/model-upgrade.js";
import type { ManagedEngine } from "../core/core-state.js";
import { resolveGpuBudgetGb } from "./gpu-memory-budget.js";
import { marketedRamGb } from "./host-ram.js";
import { estimateMemoryBandwidth } from "./memory-bandwidth.js";
import { pickBestDevice, resolveManagedDevice, sharesSystemMemory, type GpuDevice } from "./gpu-devices.js";
import { readCoreBackend } from "../core/core-state.js";
import { cpuMoeBackendIdentity } from "../core/core-moe-backend.js";
import { coreBackendSpawn } from "../core/core-backend-env.js";
import { probeDevices } from "./gpu-devices.js";
import { probeManagedDevices } from "./managed-devices.js";
import { probeNvidiaVramMiB } from "./nvidia-smi-vram.js";

const BYTES_PER_GB = 1_000_000_000;

export interface ProbeMachineInput {
  dataDir: string;
  engine?: ManagedEngine;
  /** `config.localModels.managed.device`. */
  configuredDevice?: string;
  /** A nonempty managed tensorSplit keeps all devices visible on auto. */
  multiGpu?: boolean;
  platform?: NodeJS.Platform;
  /** Seams for tests. */
  totalRamBytes?: number;
  freeRamBytes?: number;
  measureExpertMemory?: boolean;
  listDevices?: () => Promise<{ devices: GpuDevice[]; error: string | null }>;
  nvidiaVramMiB?: () => Promise<number | null>;
  freeDiskBytes?: (path: string) => Promise<number | null>;
  /** `os.cpus()[0].model`, which names the Apple chip (ATO-450). */
  cpuModel?: string;
}

export async function probeMachineForModels(
  input: ProbeMachineInput,
): Promise<MachineForModels> {
  const platform = input.platform ?? process.platform;
  const totalRamBytes = input.totalRamBytes ?? totalmem();
  const ramGb = marketedRamGb(totalRamBytes);
  const freeBytes = await (input.freeDiskBytes ?? freeDiskBytesAt)(
    input.dataDir,
  );
  const freeDiskGb = freeBytes === null ? null : freeBytes / BYTES_PER_GB;

  if (platform === "darwin") {
    return {
      ramGb,
      gpuBudgetGb: resolveGpuBudgetGb({
        platform,
        totalRamBytes,
        devices: [],
        configuredDevice: input.configuredDevice,
      }),
      freeDiskGb,
      cpuOnly: false,
      bandwidth: estimateMemoryBandwidth({
        platform,
        cpuModel: input.cpuModel ?? cpus()[0]?.model,
        hasGpu: true,
      }),
    };
  }

  if (input.configuredDevice === "cpu") {
    return {
      ramGb,
      gpuBudgetGb: null,
      freeDiskGb,
      cpuOnly: true,
      bandwidth: estimateMemoryBandwidth({ platform, hasGpu: false }),
    };
  }

  const measureExperts = input.engine === "atomic-core" && input.measureExpertMemory === true;
  const backend = measureExperts ? readCoreBackend(input.dataDir) : null;
  const identity = backend ? cpuMoeBackendIdentity(input.dataDir, backend) : null;
  const readDevices = input.listDevices ?? (() => {
    if (!measureExperts) return probeManagedDevices(input.dataDir, input.engine);
    if (!backend || !identity) return Promise.resolve({ devices: [], error: "No verified backend for expert placement" });
    return probeDevices(backend.binary, coreBackendSpawn(backend.binary));
  });
  const probe = await readDevices().catch(
    (err: unknown) => ({
      devices: [] as GpuDevice[],
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  if (probe.error === null) {
    const budget = resolveGpuBudgetGb({
      platform, totalRamBytes, devices: probe.devices, configuredDevice: input.configuredDevice,
    });
    const bestId = pickBestDevice(probe.devices);
    const cpuOnly = bestId === null;
    const capacityDevice = input.configuredDevice && input.configuredDevice !== "auto" ? input.configuredDevice : bestId;
    // The catalog uses installed capacity for its ordinary picks. Only expert
    // placement requires current headroom on one device actually pinned by the launch.
    const placementDevice = identity && backend ? await resolveManagedDevice(backend.binary, input.configuredDevice, {
      multiGpu: input.multiGpu, listDevices: async () => probe.devices,
    }) : undefined;
    const gpu = probe.devices.find(d => d.id === placementDevice);
    const freeRam = input.freeRamBytes ?? freemem();
    const expertMemory = identity && gpu && !sharesSystemMemory(gpu) && gpu.freeMemMiB > 0 && gpu.totalMemMiB >= gpu.freeMemMiB &&
      Number.isFinite(freeRam) && freeRam > 0 && cpuMoeBackendIdentity(input.dataDir) === identity
      ? { ramGb: freeRam / BYTES_PER_GB, gpuGb: gpu.freeMemMiB * 1024 ** 2 / BYTES_PER_GB } : undefined;
    return {
      ...(expertMemory ? { expertMemory } : {}),
      ramGb,
      gpuBudgetGb: budget,
      freeDiskGb,
      cpuOnly,
      bandwidth: estimateMemoryBandwidth({
        platform,
        gpuDescription: probe.devices.find((d) => d.id === capacityDevice)?.description,
        hasGpu: !cpuOnly && budget !== null,
      }),
    };
  }

  // The engine is not installed yet (a first launch): ask the NVIDIA
  // driver directly. No answer leaves the GPU unknown, not absent — RAM
  // alone then decides, as the first-run picker always has.
  const vramMiB = await (input.nvidiaVramMiB ?? probeNvidiaVramMiB)().catch(
    () => null,
  );
  const hasVram = vramMiB !== null && vramMiB > 0;
  return {
    ramGb,
    gpuBudgetGb: hasVram ? (vramMiB * 1024 * 1024) / BYTES_PER_GB : null,
    freeDiskGb,
    cpuOnly: false,
    // nvidia-smi gives no name here: an NVIDIA card of unknown model.
    bandwidth: estimateMemoryBandwidth({
      platform,
      gpuDescription: hasVram ? "NVIDIA" : undefined,
      hasGpu: hasVram,
    }),
  };
}

/** Free bytes on the disk holding `path` (or its nearest existing parent). */
async function freeDiskBytesAt(path: string): Promise<number | null> {
  let at = path;
  while (!existsSync(at)) {
    const up = dirname(at);
    if (up === at) return null;
    at = up;
  }
  try {
    const s = await statfs(at);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}
