import { describe, expect, it } from "vitest";

import { getLocalModelDef, LOCAL_MODELS_CATALOG } from "./models-catalog.js";

describe("catalog sampling recommendations", () => {
  it("preserves both thinking modes and shared fields from the published cards", () => {
    const split = getLocalModelDef("qwen-3.5-4b").sampling;
    expect(split).toMatchObject({ topK: 20, thinking: { temperature: 1, topP: 0.95 }, noThinking: { temperature: 0.7, topP: 0.8 } });
    expect(getLocalModelDef("gemma-4-e4b").sampling).toEqual({ temperature: 1, topP: 0.95, topK: 64 });
  });

  it("uses the upstream shared Qwen recommendations for Qwen 3 Next", () => {
    expect(getLocalModelDef("qwen-3-next-80b-a3b").sampling).toEqual({
      topK: 20,
      minP: 0,
      repeatPenalty: 1,
      thinking: { temperature: 1, topP: 0.95 },
      noThinking: { temperature: 0.7, topP: 0.8 },
    });
    expect(LOCAL_MODELS_CATALOG.filter(m => !m.sampling).map(m => m.id)).toEqual([]);
  });
});
