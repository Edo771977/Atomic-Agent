import { closeSync, constants, fstatSync, lstatSync, openSync, realpathSync, type BigIntStats } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { resolveChatModelWeightsPath, resolveModelsDir } from "../backend-paths.js";
import { readGgufMetadataFromFd, type GgufValue } from "./gguf-metadata.js";
import { LOCAL_MODELS_CATALOG } from "./models-catalog.js";

/** Bounded recommendations from the loaded managed GGUF (ATO-2202). */
export interface ModelSamplingDefaults {
  temperature?: number;
  topP?: number;
  topK?: number;
  minP?: number;
  repeatPenalty?: number;
  repeatLastN?: number;
}

type SamplingField = keyof ModelSamplingDefaults;

/** llama.cpp's key for each field (`LLM_KV_GENERAL_SAMPLING_*`). */
export const GGUF_SAMPLING_KEYS: Readonly<Record<SamplingField, string>> = {
  temperature: "general.sampling.temp",
  topP: "general.sampling.top_p",
  topK: "general.sampling.top_k",
  minP: "general.sampling.min_p",
  repeatPenalty: "general.sampling.penalty_repeat",
  repeatLastN: "general.sampling.penalty_last_n",
};

const MAX_INTEGER_SAMPLER = 4096;
const MAX_HEADER_BYTES = 8 * 1024 * 1024;
const MAX_CACHED_HEADERS = 16;

function accept(field: SamplingField, raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  if (field === "topK" || field === "repeatLastN") {
    return Number.isSafeInteger(raw) && raw >= 0 && raw <= MAX_INTEGER_SAMPLER ? raw : undefined;
  }
  const valid = field === "temperature" ? raw >= 0 && raw <= 5
    : field === "topP" ? raw > 0 && raw <= 1
    : field === "minP" ? raw >= 0 && raw <= 1
    : raw > 0 && raw <= 5;
  // Validate the original number first. Formatting a FLOAT32 must not
  // turn an out-of-range value into an admitted one.
  return valid ? Number(raw.toPrecision(7)) : undefined;
}

export function samplingFromGgufKeys(keys: Readonly<Record<string, GgufValue>>): ModelSamplingDefaults {
  const out: ModelSamplingDefaults = {};
  for (const field of Object.keys(GGUF_SAMPLING_KEYS) as SamplingField[]) {
    const value = accept(field, keys[GGUF_SAMPLING_KEYS[field]]);
    if (value !== undefined) out[field] = value;
  }
  return out;
}

const cache = new Map<string, { stamp: string; settings: ModelSamplingDefaults | null }>();

function sameFile(a: BigIntStats, b: BigIntStats): boolean {
  return a.ino !== 0n && a.dev === b.dev && a.ino === b.ino && b.isFile() && b.nlink === 1n
    && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

/** Never look beside the selected file. Replacements invalidate the bounded cache. */
export function loadModelSamplingDefaults(modelPath: string): ModelSamplingDefaults | null {
  let fd: number | undefined;
  try {
    const candidate = lstatSync(modelPath, { bigint: true });
    if (!candidate.isFile() || candidate.nlink !== 1n) return null;
    fd = openSync(modelPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const opened = fstatSync(fd, { bigint: true });
    if (!sameFile(candidate, opened)) return null;
    const stamp = [opened.dev, opened.ino, opened.size, opened.mtimeNs, opened.ctimeNs].join(":");
    const previous = cache.get(modelPath);
    if (previous?.stamp === stamp) return previous.settings;
    const defaults = samplingFromGgufKeys(readGgufMetadataFromFd(fd, { maxBytes: MAX_HEADER_BYTES, maxArrayElements: 0 }).keys);
    if (!sameFile(opened, fstatSync(fd, { bigint: true })) || !sameFile(opened, lstatSync(modelPath, { bigint: true }))) return null;
    const settings = Object.keys(defaults).length === 0 ? null : Object.freeze(defaults);
    if (cache.size >= MAX_CACHED_HEADERS && !cache.has(modelPath)) cache.delete(cache.keys().next().value!);
    cache.set(modelPath, { stamp, settings });
    return settings;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export interface ManagedSamplingBinding {
  modelId: string;
  modelPath: string;
}

const pathKey = (path: string): string => process.platform === "win32" ? path.toLowerCase() : path;

/** Core's record can confirm a catalog path. It can never choose a path to open. */
export function readManagedModelSampling(dataDir: string, binding: ManagedSamplingBinding, requestedModelId?: string): ModelSamplingDefaults | null {
  if (requestedModelId !== undefined && requestedModelId !== binding.modelId) return null;
  const model = LOCAL_MODELS_CATALOG.find(def => def.id === binding.modelId);
  if (!model || model.localPath || !isAbsolute(binding.modelPath)) return null;
  const expected = resolve(resolveChatModelWeightsPath(dataDir, model));
  if (pathKey(resolve(binding.modelPath)) !== pathKey(expected)) return null;
  try {
    const root = realpathSync.native(resolveModelsDir(dataDir));
    const actual = realpathSync.native(expected);
    if (pathKey(actual) !== pathKey(resolve(root, model.id, model.filename))) return null;
    return loadModelSamplingDefaults(actual);
  } catch {
    return null;
  }
}
