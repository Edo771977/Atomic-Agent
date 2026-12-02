import { expect, it } from "vitest";
import { quantFitFor } from "./quant-fit.js";
import type { MachineForModels } from "./model-upgrade.js";

const machine: MachineForModels = {
  ramGb: 32, gpuBudgetGb: 8, freeDiskGb: 100, cpuOnly: false,
  bandwidth: { gpuGbPerSec: 272, ramGbPerSec: 50, unified: false },
};
function placement(overrides: Partial<MachineForModels>) {
  return quantFitFor(22.4, { ...machine, ...overrides }, 3 / 35).placement;
}
it("requires opt-in and current free memory from the selected compatible backend", () => {
  expect(placement({})).not.toBe("split");
  expect(placement({ cpuMoe: "auto" })).not.toBe("split");
  expect(placement({ cpuMoe: "auto", expertMemory: { ramGb: 2, gpuGb: 8 } })).not.toBe("split");
  expect(placement({ cpuMoe: "auto", expertMemory: { ramGb: 32, gpuGb: 0.1 } })).not.toBe("split");
  expect(placement({ cpuMoe: "auto", expertMemory: { ramGb: 32, gpuGb: 8 } })).toBe("split");
});

it("uses the current free VRAM when total capacity would suggest full residency", () => {
  expect(placement({ cpuMoe: "auto", gpuBudgetGb: 32, expertMemory: { ramGb: 32, gpuGb: 8 } })).toBe("split");
});
