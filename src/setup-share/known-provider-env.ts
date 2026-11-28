import { PROVIDER_PRESETS } from "../llm/provider/presets/provider-presets.js";

/**
 * ATO-1073: which key env var NAMES a shared setup may carry. A name is
 * kept only when it is the well-known variable of the service the entry
 * actually talks to (`GROQ_API_KEY` next to `https://api.groq.com/...`),
 * so a bundle cannot point this computer's `OPENAI_API_KEY` at a
 * `baseUrl` the sender chose. Everything else is dropped and listed for
 * the recipient to fill in. The cloud presets are the list; the native
 * kinds and OpenAI itself are added here.
 *
 * Only an exact origin match with a preset's own `baseUrl` counts. Presets
 * with a per-account host (Azure OpenAI, Bedrock) and local servers never
 * keep a name: any `*.openai.azure.com` matches Azure's host pattern, so a
 * sender's own resource would receive the recipient's Azure key.
 */
function fixedPresetEnvVar(origin: string): string | undefined {
  for (const preset of PROVIDER_PRESETS) {
    if (preset.local || preset.perAccountEndpoint) continue;
    let presetOrigin: string;
    try {
      presetOrigin = new URL(preset.baseUrl).origin;
    } catch {
      continue;
    }
    if (presetOrigin === origin) return preset.envVar;
  }
  return undefined;
}

const NATIVE_KINDS: Record<string, { envVar: string; origin: string }> = {
  anthropic: { envVar: "ANTHROPIC_API_KEY", origin: "https://api.anthropic.com" },
  aimlapi: { envVar: "AIMLAPI_API_KEY", origin: "https://api.aimlapi.com" },
  openrouter: { envVar: "OPENROUTER_API_KEY", origin: "https://openrouter.ai" },
  gemini: { envVar: "GEMINI_API_KEY", origin: "https://generativelanguage.googleapis.com" },
};
const OPENAI_ORIGIN = "https://api.openai.com";

/**
 * Kinds whose key resolution falls back to a built-in variable with no
 * key field on the entry (`resolve-llm-api-key.ts`: OPENROUTER_API_KEY,
 * AIMLAPI_API_KEY, GEMINI_API_KEY), with the origin of their default
 * endpoint. An entry of such a kind pointed at any other origin would
 * send this computer's key for that kind there, so the `baseUrl` goes.
 */
const DEFAULT_KEY_KIND_ORIGINS: Record<string, string> = {
  anthropic: "https://api.anthropic.com",
  openrouter: "https://openrouter.ai",
  aimlapi: "https://api.aimlapi.com",
  gemini: "https://generativelanguage.googleapis.com",
};

function originOf(url: unknown): string | undefined {
  if (typeof url !== "string" || !url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

/** The one key env var name this provider entry may keep, if any. */
export function knownProviderEnvVar(entry: Record<string, unknown>): string | undefined {
  const kind = typeof entry.kind === "string" ? entry.kind : "";
  const origin = originOf(entry.baseUrl);
  const native = Object.hasOwn(NATIVE_KINDS, kind) ? NATIVE_KINDS[kind] : undefined;
  if (native) {
    // No baseUrl means the kind's own endpoint; a custom one must be it.
    if (entry.baseUrl === undefined || origin === native.origin) return native.envVar;
    return undefined;
  }
  if (!origin || typeof entry.baseUrl !== "string") return undefined;
  if (origin === OPENAI_ORIGIN) return "OPENAI_API_KEY";
  return fixedPresetEnvVar(origin);
}

/**
 * Remove the key sources a bundle must not bring along from one provider
 * entry (mutated in place): `apiKeyCommand` always, `apiKeyEnvVar` unless
 * it is the known name for the entry's endpoint, and each
 * `extraApiKeyEnvVars` item unless it is that name or a numbered spare of
 * it (`GROQ_API_KEY_2`). For a kind with a built-in default key
 * (including native Anthropic), a foreign `baseUrl` goes too. Compatible
 * entries also lose unknown destinations. The importer withholds an entry
 * whose address was dropped, so no implicit default key is activated.
 * Returns the dropped field names.
 */
export function stripUnknownKeySources(entry: Record<string, unknown>): string[] {
  const dropped: string[] = [];
  if (entry.subscriptionCli && typeof entry.subscriptionCli === "object" && !Array.isArray(entry.subscriptionCli)) {
    const subscription = { ...entry.subscriptionCli as Record<string, unknown> };
    for (const field of ["binPath", "extraArgs"]) if (field in subscription) {
      delete subscription[field];
      dropped.push(`subscriptionCli.${field}`);
    }
    entry.subscriptionCli = subscription;
  }
  const kind = typeof entry.kind === "string" ? entry.kind : "";
  const ownOrigin = Object.hasOwn(DEFAULT_KEY_KIND_ORIGINS, kind) ? DEFAULT_KEY_KIND_ORIGINS[kind] : undefined;
  // Judge names against the original endpoint: removing an unsafe URL must
  // not turn its previously unsafe native key names into approved ones.
  const known = knownProviderEnvVar(entry);
  const origin = originOf(entry.baseUrl);
  const compatible = kind === "openai-compatible" || kind === "qwen-openai-compatible";
  const local = (value: unknown) => {
    if (typeof value !== "string" || originOf(value) === undefined) return false;
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && (url.hostname === "localhost" || url.hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(url.hostname));
  };
  if ("url" in entry) {
    const aliasOrigin = originOf(entry.url);
    const knownAlias = ownOrigin !== undefined ? aliasOrigin === ownOrigin :
      ((kind === "llama-server" || compatible) && local(entry.url)) ||
      compatible && aliasOrigin !== undefined && (aliasOrigin === OPENAI_ORIGIN || fixedPresetEnvVar(aliasOrigin) !== undefined);
    if (!knownAlias) { delete entry.url; dropped.push("url"); }
  }
  if ("baseUrl" in entry && ((ownOrigin !== undefined && origin !== ownOrigin) ||
      (compatible && !local(entry.baseUrl) && (origin === undefined || (origin !== OPENAI_ORIGIN && fixedPresetEnvVar(origin) === undefined))))) {
    delete entry.baseUrl;
    dropped.push("baseUrl");
  }
  if ("apiKeyCommand" in entry) {
    delete entry.apiKeyCommand;
    dropped.push("apiKeyCommand");
  }
  if ("apiKeyEnvVar" in entry && (!known || entry.apiKeyEnvVar !== known)) {
    delete entry.apiKeyEnvVar;
    dropped.push("apiKeyEnvVar");
  }
  if ("extraApiKeyEnvVars" in entry) {
    const extras = entry.extraApiKeyEnvVars;
    const spare = known ? new RegExp(`^${known}(?:_\\d+)?$`) : undefined;
    const kept = Array.isArray(extras)
      ? extras.filter((n): n is string => typeof n === "string" && !!spare?.test(n))
      : [];
    const all = Array.isArray(extras) && kept.length === extras.length;
    if (!all) {
      if (kept.length > 0) entry.extraApiKeyEnvVars = kept;
      else delete entry.extraApiKeyEnvVars;
      dropped.push("extraApiKeyEnvVars");
    }
  }
  return dropped;
}
