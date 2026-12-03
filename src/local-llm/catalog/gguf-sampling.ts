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

function fileIdentity(stat: BigIntStats): string | undefined {
  if (!stat.isFile() || stat.nlink !== 1n || stat.ino === 0n) return undefined;
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
}

/** Never look beside the selected file. Replacements invalidate the bounded cache. */
export function loadModelSamplingDefaults(modelPath: string, loadIdentity?: string): ModelSamplingDefaults | null {
  let fd: number | undefined;
  try {
    const stamp = fileIdentity(lstatSync(modelPath, { bigint: true }));
    if (!stamp || (loadIdentity !== undefined && stamp !== loadIdentity)) return null;
    const opened = openSync(modelPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    fd = opened;
    if (fileIdentity(fstatSync(opened, { bigint: true })) !== stamp) return null;
    const previous = cache.get(modelPath);
    const unchanged = () => fileIdentity(fstatSync(opened, { bigint: true })) === stamp
      && fileIdentity(lstatSync(modelPath, { bigint: true })) === stamp;
    if (previous?.stamp === stamp) return unchanged() ? previous.settings : null;
    const defaults = samplingFromGgufKeys(readGgufMetadataFromFd(opened, { maxBytes: MAX_HEADER_BYTES, maxArrayElements: 0 }).keys);
    if (!unchanged()) return null;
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
  loadIdentity?: string;
}

const pathKey = (path: string): string => process.platform === "win32" ? path.toLowerCase() : path;

/** Core's record can confirm a catalog path. It can never choose a path to open. */
function catalogSamplingPath(dataDir: string, binding: ManagedSamplingBinding): string | undefined {
  const model = LOCAL_MODELS_CATALOG.find(def => def.id === binding.modelId);
  if (!model || model.localPath || !isAbsolute(binding.modelPath)) return undefined;
  const expected = resolve(resolveChatModelWeightsPath(dataDir, model));
  if (pathKey(resolve(binding.modelPath)) !== pathKey(expected)) return undefined;
  const root = realpathSync.native(resolveModelsDir(dataDir));
  const actual = realpathSync.native(expected);
  return pathKey(actual) === pathKey(resolve(root, model.id, model.filename)) ? actual : undefined;
}

/** File identity only. The Core protocol supplies a path, not an open file handle. */
export function catalogSamplingFileIdentity(dataDir: string, binding: ManagedSamplingBinding): string | undefined {
  try {
    const actual = catalogSamplingPath(dataDir, binding);
    return actual ? fileIdentity(lstatSync(actual, { bigint: true })) : undefined;
  } catch {
    return undefined;
  }
}

export function readManagedModelSampling(dataDir: string, binding: ManagedSamplingBinding, requestedModelId?: string): ModelSamplingDefaults | null {
  if (typeof binding.loadIdentity !== "string" || (requestedModelId !== undefined && requestedModelId !== binding.modelId)) return null;
  try {
    const actual = catalogSamplingPath(dataDir, binding);
    return actual ? loadModelSamplingDefaults(actual, binding.loadIdentity) : null;
  } catch {
    return null;
  }
}
