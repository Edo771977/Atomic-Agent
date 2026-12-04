import type { ModelSamplingDefaults } from "./gguf-sampling.js";

/** Published model-card guidance for display in the local catalog. */
export interface LocalModelSampling extends ModelSamplingDefaults {
  thinking?: ModelSamplingDefaults;
  noThinking?: ModelSamplingDefaults;
}

/**
 * Qwen3.5 4B / 9B / 35B-A3B, Qwen3.6 and Qwen3.8 (the reduced-refusal
 * 3.8 build too): the "Best practices" tables of Qwen/Qwen3.5-4B,
 * Qwen/Qwen3.6-27B and Qwen/Qwen3.8-27B agree on these fields.
 */
export const QWEN_SAMPLING: LocalModelSampling = {
  topK: 20,
  minP: 0,
  repeatPenalty: 1,
  thinking: { temperature: 1, topP: 0.95 },
  noThinking: { temperature: 0.7, topP: 0.8 },
};

/** Qwen3.5 2B: thinks only when asked; its thinking-off set is wider. */
export const QWEN_35_SMALL_SAMPLING: LocalModelSampling = {
  topK: 20,
  minP: 0,
  repeatPenalty: 1,
  thinking: { temperature: 1, topP: 0.95 },
  noThinking: { temperature: 1, topP: 1 },
};

/** Gemma 4: one set for thinking on and off (google/gemma-4-31B-it). */
export const GEMMA_4_SAMPLING: LocalModelSampling = {
  temperature: 1,
  topP: 0.95,
  topK: 64,
};

/** Nemotron 3.5 Lightning: temperature and top-p only, both modes. */
export const NEMOTRON_35_SAMPLING: LocalModelSampling = {
  temperature: 1,
  topP: 0.95,
};

/** Muse Glimmer: one set; reasoning strength is a prompt line, not sampling. */
export const MUSE_GLIMMER_SAMPLING: LocalModelSampling = {
  temperature: 1,
  topP: 0.95,
  topK: 64,
};
