import { PERSONA_NAME_PATTERN } from "../config/agent/persona-config.js";
import type { UserLlmProviderEntry, UserModelEntry } from "../config/llm-config.js";
import { knownSecretsFromEnv, maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";
import { assertBoundedSetupData } from "./setup-data-bounds.js";
import { isSecretConfigKey } from "../config/config-paths.js";
import { knownProviderEnvVar, stripUnknownKeySources } from "./known-provider-env.js";

/**
 * ATO-1073: the part of `config.json` that goes into a shared setup, with
 * every credential blanked.
 *
 * Only three sections are carried, by allow-list: `mcp.servers`,
 * `llm.providers` and `agent.personas.definitions`. Everything else in
 * the file is either personal (project bindings, trust answers, paths on
 * this computer) or a setting that could hold a key under a name that
 * does not look like one (a channel's webhook URL), so it stays home.
 *
 * Inside those sections a value is blanked (set to "") when:
 *  - its key is secret-named (`apiKey`, `token`, `password`, `clientSecret`;
 *    the same test `config list` masks with, isSecretConfigKey);
 *  - it sits in an `env` or `headers` map, where `GITHUB_TOKEN` or
 *    `Authorization` carries the key without a secret-looking name;
 *  - it follows a secret-named flag in `args` (`--api-key xyz`, `--token=xyz`);
 *  - it looks like a known key format anywhere (`sk-…`, `ghp_…`, `xoxb-…`).
 * A remote MCP URL, or a provider URL outside fixed preset origins, loses
 * its path as well. Other URLs keep their address but lose `user:pass@` and secret-named query
 * parameters. A provider's `apiKeyCommand` is dropped whole (it is a
 * program to run, not a value to blank), and so is a key env var name
 * that is not the known one for the provider's address. Every blanked
 * spot is listed, so the recipient knows what to fill in.
 */
export interface ShareableConfig {
  config: Record<string, unknown>;
  redacted: string[];
  mcpServers: string[];
  providers: string[];
  personas: string[];
}

const secretName = (key: string): boolean => isSecretConfigKey(key) || /api.?key|private.?key|authorization|access.?token|password|passwd|secret|credential|^(?:pat|bearer|cookie)$/i.test(key);
const ALL_VALUES_MAPS = new Set(["env", "headers"]);
/**
 * Key names that hold the name of where a key lives, not the key
 * (`apiKeyEnvVar`, `extraApiKeyEnvVars`, `apiKeyHeader`): kept when the value
 * is a plain name.
 */
const NAME_KEY = /(Env|EnvVars?|Header)$/;
const ENV_NAME_KEY = /(Env|EnvVars?)$/;
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
const invalidEnvName = (key: string, value: unknown): boolean => ENV_NAME_KEY.test(key) && !(typeof value === "string" && ENV_NAME.test(value));
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const SECRET_FLAG = /^(?:-p|--(?:pat|bearer)|--?[A-Za-z0-9_-]*(?:token|key|secret|password|passwd|auth|credential)[A-Za-z0-9_-]*)$/i;
const KEY_SHAPED =
  /\b(sk-[A-Za-z0-9_-]{16,}|sk_(live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[A-Za-z0-9_-]{20,}|glpat-[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|ntn_[A-Za-z0-9]{20,})/;

export function looksLikeKey(value: string): boolean {
  return KEY_SHAPED.test(value) || /\d{6,}:[A-Za-z0-9_-]{30,}/.test(value);
}

function asObject(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

/** A URL without its user info and secret-named query values; null when nothing changed. */
function redactUrl(value: string): string | null {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  let changed = false;
  if (url.hash) { url.hash = ""; changed = true; }
  if (url.username || url.password) {
    url.username = "";
    url.password = "";
    changed = true;
  }
  for (const name of [...url.searchParams.keys()]) {
    if (url.searchParams.get(name)) {
      url.searchParams.set(name, "");
      changed = true;
    }
  }
  return changed ? url.toString() : null;
}

class Redactor {
  readonly redacted: string[] = [];
  constructor(private readonly known: readonly KnownSecret[]) {}

  value(value: unknown, path: string, key: string, blankAll: boolean): unknown {
    if (Array.isArray(value)) {
      if (key === "args" && !blankAll) return this.args(value, path);
      return value.map((item, i) => this.value(item, `${path}[${i}]`, key, blankAll));
    }
    if (invalidEnvName(key, value)) return this.blank(path);
    const obj = asObject(value);
    if (obj) {
      const out: Record<string, unknown> = {};
      for (const [child, inner] of Object.entries(obj)) {
        const all = blankAll || (secretName(key) && !NAME_KEY.test(key)) || ALL_VALUES_MAPS.has(child.toLowerCase());
        out[child] = this.value(inner, `${path}.${child}`, child, all);
      }
      return out;
    }
    if ((blankAll || (secretName(key) && (!NAME_KEY.test(key) || typeof value !== "string"))) && value !== "") return this.blank(path);
    if (typeof value !== "string" || value === "") return value;
    const secretKey = secretName(key) && !(NAME_KEY.test(key) && PLAIN_NAME.test(value));
    if (blankAll || secretKey || looksLikeKey(value) || /(?:\/\/)?[^\s/:@]+:[^\s/@]+@(?=[^\s/@])/.test(value)) return this.blank(path);
    const url = redactUrl(value);
    if (maskSecrets(url ?? value, this.known) !== (url ?? value)) return this.blank(path);
    if (url !== null) {
      this.redacted.push(path);
      return url;
    }
    return value;
  }

  origin(value: unknown, path: string): string {
    this.redacted.push(path);
    if (typeof value !== "string") return "";
    try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) ? url.origin : ""; } catch { return ""; }
  }

  private args(list: unknown[], path: string): unknown[] {
    const out: unknown[] = [];
    for (let i = 0; i < list.length; i++) {
      const arg = list[i];
      const at = `${path}[${i}]`;
      if (typeof arg !== "string") {
        throw new Error("Setup command arguments must be strings");
      }
      const prev = i > 0 ? list[i - 1] : undefined;
      const eq = arg.indexOf("=");
      if (arg.startsWith("-") && eq > 0 && SECRET_FLAG.test(arg.slice(0, eq)) && eq < arg.length - 1) {
        this.redacted.push(at);
        out.push(arg.slice(0, eq + 1));
      } else if (/authorization\s*:\s*bearer\s+\S+/i.test(arg) || (typeof prev === "string" && (/authorization\s*:\s*bearer\s*$/i.test(prev) || SECRET_FLAG.test(prev))) || (typeof prev === "string" && /^bearer$/i.test(prev) && typeof list[i - 2] === "string" && /^authorization:$/i.test(list[i - 2] as string))) {
        out.push(this.blank(at));
      } else {
        out.push(this.value(arg, at, "args", false));
      }
    }
    return out;
  }

  private blank(path: string): string {
    this.redacted.push(path);
    return "";
  }
}

const PROVIDER_FIELDS = ["id", "kind", "privacy", "modelMode", "modelModes", "url", "apiKey", "model", "baseUrl", "apiKeyEnvVar", "extraApiKeyEnvVars", "defaultChatModel", "defaultEmbeddingModel", "headers", "apiKeyHeader", "supportsTools", "supportsVision", "supportsAudio", "requestTimeoutMs", "maxOutputTokens", "promptCache", "messageShape", "providerPreferences", "extraBody", "strictTools", "userModels", "subscriptionCli"] satisfies (keyof UserLlmProviderEntry)[];
const MODEL_FIELDS = ["id", "kind", "contextWindow", "dim", "supportsVision", "supportsAudio", "supportsTools", "supportsPromptCache", "reasoningFormat", "pricing", "params"] satisfies (keyof UserModelEntry)[];

function named(list: unknown, idKey: string): Array<{ id: string; entry: Record<string, unknown> }> {
  if (!Array.isArray(list)) return [];
  const out: Array<{ id: string; entry: Record<string, unknown> }> = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const entry = asObject(raw);
    const id = entry?.[idKey];
    if (entry && typeof id === "string" && id) {
      if (looksLikeKey(id)) throw new Error("Setup contains credential-bearing names");
      if (seen.has(id.toLowerCase())) throw new Error("Setup contains duplicate identities");
      seen.add(id.toLowerCase());
      out.push({ id, entry });
    }
  }
  return out;
}

export function buildShareableConfig(raw: Record<string, unknown>): ShareableConfig {
  assertBoundedSetupData(raw);
  const known: KnownSecret[] = [...knownSecretsFromEnv()];
  const gather = (value: unknown, key = "", blankAll = false): void => {
    if (typeof value === "string" && value && (blankAll || invalidEnvName(key, value) || secretName(key) && !(NAME_KEY.test(key) && PLAIN_NAME.test(value)))) known.push({ value, label: "setup" });
    else if (Array.isArray(value)) for (const item of value) gather(item, key, blankAll);
    else if (value !== null && typeof value === "object") for (const [k,v] of Object.entries(value)) gather(v, k, blankAll || (secretName(key) && !NAME_KEY.test(key)) || ALL_VALUES_MAPS.has(k.toLowerCase()));
  };
  gather(raw);
  if (known.length > 512) throw new Error("Setup credential inventory exceeds bounds");
  const checkKeys = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    for (const [key,child] of Object.entries(value)) {
      if (looksLikeKey(key) || maskSecrets(key, known) !== key) throw new Error("Setup contains credential-bearing names");
      checkKeys(child);
    }
  };
  checkKeys(raw);
  const r = new Redactor(known);
  const cleanId = (id: string): string => { if (looksLikeKey(id) || maskSecrets(id, known) !== id) throw new Error("Setup contains credential-bearing names"); return id; };
  const take = (raw: unknown, fields: readonly string[], path: string): Record<string, unknown> => {
    const obj = asObject(raw);
    if (!obj) throw new Error("Setup section must be an object");
    return Object.fromEntries(Object.entries(obj).filter(([key]) => {
      if (fields.includes(key)) return true;
      r.redacted.push(path + "." + key); return false;
    }));
  };
  const config: Record<string, unknown> = {};
  const servers = named(asObject(raw.mcp)?.servers, "name");
  if (servers.length > 0) {
    config.mcp = {
      servers: servers.map(({ id, entry }) => {
        const path = "mcp.servers[" + id + "]";
        const rest = { ...take(entry, ["name", "transport", "env"], path), enabled: false };
        const transport = entry.transport === undefined ? undefined : take(entry.transport, ["kind", "command", "args", "cwd", "url", "headers"], path + ".transport");
        if (transport) {
          for (const key of ["kind", "command", "cwd", "url"]) if (transport[key] !== undefined && typeof transport[key] !== "string") throw new Error("Invalid setup transport field");
          (rest as Record<string, unknown>).transport = transport;
        }
        if (transport && Object.hasOwn(transport, "url")) (rest as Record<string, unknown>).transport = { ...transport, url: r.origin(transport.url, "mcp.servers[" + id + "].transport.url") };
        for (const key of ["trust", "approval", "trustedReadOnlyTools", "localOnlyEgress"]) {
          if (Object.hasOwn(rest, key)) { delete (rest as Record<string, unknown>)[key]; r.redacted.push(`mcp.servers[${id}].${key}`); }
        }
        return r.value(rest, `mcp.servers[${id}]`, "", false);
      }),
    };
  }
  const providers = named(asObject(raw.llm)?.providers, "id");
  if (providers.length > 0) {
    config.llm = {
      providers: providers.map(({ id, entry }) => {
        // A key command runs on the recipient's computer, and blanking its
        // argv items leaves a list the config parser rejects: it is left
        // out whole and listed, so the recipient sets their own. A key env
        // var name stays only for a known service at its own address
        // (known-provider-env.ts); import applies the same rule.
        const path = "llm.providers[" + id + "]";
        const rest = take(entry, PROVIDER_FIELDS, path);
        if (rest.privacy !== undefined) rest.privacy = take(rest.privacy, ["shield"], path + ".privacy");
        if (rest.subscriptionCli !== undefined) rest.subscriptionCli = take(rest.subscriptionCli, ["cli", "streaming", "maxBudgetUsd"], path + ".subscriptionCli");
        if (Array.isArray(rest.userModels)) rest.userModels = rest.userModels.map((model, i) => {
          const item = take(model, MODEL_FIELDS, path + ".userModels[" + i + "]");
          if (item.pricing !== undefined) {
            const pricing = take(item.pricing, ["input", "output", "cacheRead", "cacheWrite", "longContext", "serviceTierMultipliers"], path + ".pricing");
            if (pricing.longContext !== undefined) pricing.longContext = take(pricing.longContext, ["thresholdTokens", "input", "output", "cacheRead", "cacheWrite"], path + ".pricing.longContext");
            item.pricing = pricing;
          }
          return item;
        });
        if (Object.hasOwn(rest, "baseUrl") && !knownProviderEnvVar(entry)) rest.baseUrl = r.origin(rest.baseUrl, "llm.providers[" + id + "].baseUrl");
        for (const key of stripUnknownKeySources(rest)) r.redacted.push(`llm.providers[${id}].${key}`);
        return r.value(rest, `llm.providers[${id}]`, "", false);
      }),
    };
  }
  const definitions = asObject(asObject(asObject(raw.agent)?.personas)?.definitions) ?? {};
  const personas = Object.keys(definitions).map(cleanId);
  for (const name of personas) if (!PERSONA_NAME_PATTERN.test(name)) throw new Error("Invalid setup persona name");
  const safeDefinitions = Object.fromEntries(personas.map(name => {
    const entry = take(definitions[name], ["instructions", "style"], "agent.personas.definitions." + name);
    if (typeof entry.instructions !== "string" || (entry.style !== undefined && typeof entry.style !== "string")) throw new Error("Invalid setup persona text");
    return [name, entry];
  }));
  if (personas.length > 0) {
    config.agent = {
      personas: { projects: {}, definitions: r.value(safeDefinitions, "agent.personas.definitions", "", false) },
    };
  }
  return {
    config,
    redacted: r.redacted,
    mcpServers: servers.map((s) => cleanId(s.id)),
    providers: providers.map((p) => cleanId(p.id)),
    personas,
  };
}
