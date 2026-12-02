import { describe, expect, it, vi } from "vitest";

import { decideModelUpgrade, recommendModelTiers } from "../local-llm/catalog/model-upgrade.js";
import { GPU_AUTO_MAX_SLOTS } from "../local-llm/server/context-growth.js";
import {
  describeRecommendation,
  describeWorkerRecommendation,
  readRoleFlag,
  recommendJson,
  runModelsRecommend,
  workerJson,
  workerRecommendation,
  type RecommendSnapshot,
} from "./models-recommend.js";

function snapshot(activeModelId: string | null): RecommendSnapshot {
  const machine = { ramGb: 32, gpuBudgetGb: 24, freeDiskGb: 120, cpuOnly: false };
  return {
    machine,
    tiers: recommendModelTiers(machine),
    decision: decideModelUpgrade({
      machine,
      activeModelId,
      downloadedIds: ["qwen-3.5-2b"],
      managed: true,
      cloudActive: false,
    }),
    activeModelId,
  };
}

describe("models recommend --json", () => {
  it("keeps the shape the desktop reads", () => {
    const json = recommendJson(snapshot("qwen-3.5-2b"));
    expect(json).toMatchObject({
      version: 1,
      machine: { ramGb: 32, gpuBudgetGb: 24, freeDiskGb: 120, cpuOnly: false },
      activeModelId: "qwen-3.5-2b",
      upgrade: { action: "download", why: null, model: { id: "gemma-4-26b-a4b" } },
    });
    const tiers = json.tiers as Record<string, { id: string; downloadGb: number } | null>;
    expect(Object.keys(tiers)).toEqual(["fast", "balanced", "quality"]);
    expect(tiers.quality?.downloadGb).toBeGreaterThan(14);
    // ATO-1410, additive: the name and both memory figures the desktop shows.
    expect(json.tiers).toMatchObject({
      quality: { displayName: "Gemma 4 26B-A4B", minRamGb: 16, recommendedRamGb: 20 },
    });
  });

  it("says why there is nothing to do", () => {
    expect(recommendJson(snapshot("gemma-4-26b-a4b")).upgrade).toEqual({
      action: "none",
      why: "already_best",
      model: null,
    });
  });
});

describe("models recommend (text)", () => {
  it("names the machine, the three tiers and the next step", () => {
    const text = describeRecommendation(snapshot("qwen-3.5-2b"));
    expect(text).toContain("32 GB RAM");
    expect(text).toMatch(/fast\s+\S+/);
    // ATO-1410: the name and the need the desktop prints; the id stays for `models use`.
    expect(text).toMatch(/quality\s+Gemma 4 26B-A4B\s/);
    expect(text).toContain("needs 20 GB");
    expect(text).toContain("(gemma-4-26b-a4b)");
    expect(text).toContain("models upgrade");
  });
});

describe("models recommend --role worker", () => {
  it("reads the role flag in both spellings and refuses an unknown role", () => {
    expect(readRoleFlag([])).toBe("default");
    expect(readRoleFlag(["--json"])).toBe("default");
    expect(readRoleFlag(["--role", "worker"])).toBe("worker");
    expect(readRoleFlag(["--role=worker", "--json"])).toBe("worker");
    expect(readRoleFlag(["--role", "default"])).toBe("default");
    expect(readRoleFlag(["--role", "orchestrator"])).toBeNull();
    expect(readRoleFlag(["--role"])).toBeNull();
  });

  it("exits 2 on an unknown role before probing the machine", async () => {
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      expect(await runModelsRecommend(["--role", "boss"])).toBe(2);
      expect(String(err.mock.calls[0]?.[0])).toContain("--role takes default or worker");
    } finally {
      err.mockRestore();
    }
  });

  it("picks the rated worker model where the default picks by rank, and says why", () => {
    const snap = snapshot("qwen-3.5-2b");
    const pick = workerRecommendation(snap.machine, 2);
    expect(pick?.model.id).toBe("qwen-3.5-9b");
    const text = describeWorkerRecommendation(snap, pick);
    expect(text).toContain("32 GB RAM");
    expect(text).toContain("worker model for fusion (2 worker slots):");
    expect(text).toMatch(/qwen-3\.5-9b\s+5\.3 GB/);
    expect(text).toMatch(/why: rated ok as a fusion worker: single-agent GAIA L1, not a fusion-worker measurement: 52\.8%/);
    expect(text).toMatch(/fits 2 worker slots: needs about [\d.]+ GB of 32 GB/);
    expect(text).toContain("catalog rank 7");
    expect(text).toContain("models pull qwen-3.5-9b");
    // The default text still names the rank-order quality pick.
    expect(describeRecommendation(snap)).toMatch(/quality\s+Gemma 4 26B-A4B\s.*\(gemma-4-26b-a4b\)/);
  });

  it("follows the configured slot count, and sizes auto as the daemon does", () => {
    const machine = { ramGb: 64, gpuBudgetGb: 48, freeDiskGb: 200, cpuOnly: false };
    // A card with memory of its own: the daemon's auto ceiling there.
    expect(workerRecommendation(machine, "auto", "linux")?.slotsWanted).toBe(GPU_AUTO_MAX_SLOTS);
    expect(workerRecommendation(machine, 4, "linux")?.slotsWanted).toBe(4);
    // Unified memory (macOS) is not held to the card's ceiling.
    expect(workerRecommendation(machine, "auto", "darwin")!.slots).toBeGreaterThan(GPU_AUTO_MAX_SLOTS);
    expect(workerRecommendation({ ...machine, gpuBudgetGb: null, cpuOnly: true }, "auto")?.slots ?? 1).toBe(1);
  });

  it("does not promise slots the GPU cannot hold: 64 GB RAM, 32 GB card", () => {
    const ramOnly = { ramGb: 64, gpuBudgetGb: null, freeDiskGb: 200, cpuOnly: false };
    const card = { ...ramOnly, gpuBudgetGb: 32 };
    expect(workerRecommendation(ramOnly, 8, "linux")?.slots).toBe(8);
    const pick = workerRecommendation(card, 8, "linux");
    expect(pick?.slots).toBeLessThanOrEqual(4);
    expect(pick!.why[1]).toMatch(/32 GB GPU/);
  });

  it("adds role and worker to the JSON without changing the default fields", () => {
    const snap = snapshot("qwen-3.5-2b");
    const worker = workerJson(workerRecommendation(snap.machine, 2));
    expect(worker).toMatchObject({
      model: { id: "qwen-3.5-9b" },
      rating: "ok",
      slots: 2,
      slotsWanted: 2,
    });
    expect((worker!.why as string[]).length).toBe(3);
    expect(workerJson(null)).toBeNull();
  });

  it("says when nothing fits", () => {
    const tiny = { ramGb: 4, gpuBudgetGb: null, freeDiskGb: 100, cpuOnly: true };
    const snap = { ...snapshot(null), machine: tiny };
    expect(workerRecommendation(tiny, 2)).toBeNull();
    expect(describeWorkerRecommendation(snap, null)).toContain(
      "worker model for fusion: none fits this machine",
    );
  });
});

describe("models recommend with experts in RAM (ATO-2455)", () => {
  const machine = {
    ramGb: 32,
    gpuBudgetGb: 8,
    cpuMoe: "auto" as const,
    expertMemory: { ramGb: 32, gpuGb: 8 },
    freeDiskGb: 500,
    cpuOnly: false,
    bandwidth: { gpuGbPerSec: 272, ramGbPerSec: 50, unified: false },
  };
  const snap: RecommendSnapshot = {
    machine,
    tiers: recommendModelTiers(machine, { expertsInRam: true }),
    decision: decideModelUpgrade({
      machine,
      activeModelId: null,
      downloadedIds: [],
      managed: true,
      cloudActive: false,
    }),
    activeModelId: null,
  };

  it("marks the tier that runs with experts in RAM and gives its speed estimate", () => {
    const tiers = recommendJson(snap).tiers as Record<
      string,
      { id: string; fitLabel: string; expertsInRam: boolean; speed: string | null } | null
    >;
    expect(tiers.quality).toMatchObject({
      id: "qwen-3.6-35b-a3b",
      fitLabel: "Fits, experts in RAM",
      expertsInRam: true,
    });
    expect(tiers.quality?.speed).toMatch(/tok\/s, estimate$/);
    expect(tiers.fast?.expertsInRam).toBe(false);
  });

  it("says so on the text row", () => {
    expect(describeRecommendation(snap)).toMatch(
      /quality\s+.*qwen-3\.6-35b-a3b.*\(experts partly in RAM, ~\d+ tok\/s, estimate\)/,
    );
  });
});

describe("models recommend --json lists the models that fit with experts in RAM (ATO-2455)", () => {
  const pc = {
    ramGb: 32,
    gpuBudgetGb: 8,
    cpuMoe: "auto" as const,
    expertMemory: { ramGb: 32, gpuGb: 8 },
    freeDiskGb: 500,
    cpuOnly: false,
    bandwidth: { gpuGbPerSec: 272, ramGbPerSec: 50, unified: false },
  };
  const snapFor = (machine: RecommendSnapshot["machine"]): RecommendSnapshot => ({
    machine,
    tiers: recommendModelTiers(machine, { expertsInRam: true }),
    decision: decideModelUpgrade({ machine, activeModelId: null, downloadedIds: [], managed: true, cloudActive: false }),
    activeModelId: null,
  });

  it("names the GPU as dedicated and lists the MoE rows, never a dense one", () => {
    const json = recommendJson(snapFor(pc));
    expect(json.machine).toMatchObject({ dedicatedGpu: true, cpuMoe: "auto" });
    const ids = (json.expertsInRam as { id: string }[]).map((e) => e.id);
    expect(ids).toContain("qwen-3.6-35b-a3b");
    expect(ids).not.toContain("qwen-3.6-27b");
    expect(ids).not.toContain("qwen-3.5-4b");
  });

  it("is empty with cpuMoe off and on a machine without a dedicated GPU", () => {
    expect(recommendJson(snapFor({ ...pc, cpuMoe: "off" })).expertsInRam).toEqual([]);
    const json = recommendJson(snapshot("qwen-3.5-2b"));
    expect(json.expertsInRam).toEqual([]);
    expect(json.machine).toMatchObject({ dedicatedGpu: false });
  });
});
