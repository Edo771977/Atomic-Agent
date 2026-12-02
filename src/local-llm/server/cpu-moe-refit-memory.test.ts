import { expect, it } from "vitest";
import { cpuMoeContextRefit } from "./cpu-moe-context.js";

it("keeps the existing window when live RAM cannot hold the first decision's expert layers", () => {
  const inputs = {
    preference: "auto" as const, configuredContext: 0, contextSize: 32_768, firstPassLayers: 6,
    shape: { blockCount: 20, leadingDenseLayers: 0, expertCount: 8, expertBytesPerLayer: 1e9 },
    freeRamBytes: 2e9,
  };
  expect(cpuMoeContextRefit(inputs)).toBeNull();
});
