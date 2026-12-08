import { PROVIDER_PRESETS } from "../llm/provider/presets/provider-presets.js";
import { PERSONA_NAME_PATTERN } from "../config/agent/persona-config.js";
import type { UserLlmProviderEntry, UserModelEntry } from "../config/llm-config.js";
import { knownSecretsFromEnv, maskSecrets, type KnownSecret } from "../error-reporting/secret-detector.js";
import { assertBoundedSetupData } from "./setup-data-bounds.js";
import { isSecretConfigKey } from "../config/config-paths.js";
import { stripUnknownKeySources } from "./known-provider-env.js";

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
 * MCP URLs retain only known /mcp or /sse endpoints. Provider URLs
 * retain only preset paths (or llama-server /v1); query values, fragments
 * and user info are removed. A provider's `apiKeyCommand` is dropped whole (it is a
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

const secretName = (key: string): boolean => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[_\s-]+/).some(part => /^(?:token|auth|session|jwt|signature|cookie|pwd|passphrase|sig)$/i.test(part)) || isSecretConfigKey(key) || /api.?key|private.?key|authorization|access.?token|password|passwd|secret|credential|^(?:pat|bearer|cookie)$/i.test(key);
function secretField(key: string, value: unknown, path: string): boolean {
  if (/^\.?llm\.providers\[[^\]]+\]\.userModels\[\d+\]\.params\.token_limit$/.test(path) && typeof value === "number") return false;
  if (/^\.?llm\.providers\[[^\]]+\]\.userModels\[\d+\]\.params\.session_id$/.test(path) && typeof value === "string") return false;
  if (path.endsWith(".extraBody.session") && value === "default") return false;
  return secretName(key);
}
const ALL_VALUES_MAPS = new Set(["env", "headers"]);
/**
 * Key names that hold the name of where a key lives, not the key
 * (`apiKeyEnvVar`, `extraApiKeyEnvVars`, `apiKeyHeader`): kept when the value
 * is a plain name.
 */
const NAME_KEY = /(Env|EnvVars?|Header)$/;
const ENV_NAME_KEY = /(Env|EnvVars?)$/;
const ENV_NAME = /^(?![A-Z0-9]{20,}$)[A-Z_][A-Z0-9_]{0,127}$/;
const invalidEnvName = (key: string, value: unknown): boolean => ENV_NAME_KEY.test(key) && !(typeof value === "string" && ENV_NAME.test(value));
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const secretFlag = (flag: string): boolean => /^(?:-u|--proxy-user|--oauth2-bearer|-pass|--pass|--db-pass|--key)$/i.test(flag) || /^--?[A-Za-z0-9_-]+$/.test(flag) && secretName(flag.replace(/^-+/, ""));

const passwordCommand = (command: string): boolean => /^(?:mysql(?:-mcp|sh|dump|admin|import|check|show|pump)?|mariadb(?:-[a-z0-9][a-z0-9-]*)?|mongo(?:sh|dump|restore)?|sshpass)(?:\.(?:exe|cmd))?(?:@[^\s/\\]+)?$/i.test(command.split(/[\\/]/).at(-1) ?? "");
const authHeader = /^(?:-H|--header=)?(?:authorization|proxy-authorization)\s*:/i;
const credentialHeader = /^(?:-H|--header=)?(?:authorization|proxy-authorization|x-api-key|api-key|x-goog-api-key|x-auth-token|private-token|Ocp-Apim-Subscription-Key)\s*:/i;
const authScheme = /^(?:Basic|Bearer|Token|Digest|Negotiate|OAuth)$/i;
function safeOperand(flag: string, value: string): boolean {
  return /^--token-limit$/i.test(flag) && /^\d+$/.test(value) || /^--session$/i.test(flag) && value === "default";
}
function userOperand(value: string, command: string): string {
  // --user is also a pip switch and a Docker UID:GID, not always curl auth.
  const containerUser = /^(?:docker|podman)(?:\.exe)?$/i.test(command.split(/[\\/]/).at(-1) ?? "") && /^(?:\d+|[a-z_][a-z0-9_.-]*):(?:\d+|[a-z_][a-z0-9_.-]*)$/i.test(value);
  if (/^[^=:\s]+:$/.test(value)) return "";
  return /^[^=:\s]+:.+/.test(value) && !containerUser ? value.slice(0, value.indexOf(":") + 1) : value;
}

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

  value(value: unknown, path: string, key: string, blankAll: boolean, command = ""): unknown {
    if (Array.isArray(value)) {
      if (key === "args" && !blankAll) return this.args(value, path, command);
      return value.map((item, i) => this.value(item, `${path}[${i}]`, key, blankAll));
    }
    if (invalidEnvName(key, value) || /Header$/.test(key) && typeof value === "string" && !/^(?:Authorization|x-api-key|api-key|x-goog-api-key|Ocp-Apim-Subscription-Key)$/i.test(value)) return this.blank(path);
    const obj = asObject(value);
    if (obj) {
      const out: Record<string, unknown> = {};
      for (const [child, inner] of Object.entries(obj)) {
        const all = blankAll || (secretField(key, value, path) && !NAME_KEY.test(key)) || ALL_VALUES_MAPS.has(child.toLowerCase());
        out[child] = this.value(inner, `${path}.${child}`, child, all, typeof obj.command === "string" && obj.command ? obj.command : command);
      }
      return out;
    }
    if ((blankAll || (secretField(key, value, path) && (!NAME_KEY.test(key) || typeof value !== "string"))) && value !== "") return this.blank(path);
    if (typeof value !== "string" || value === "") return value;
    const secretKey = secretField(key, value, path) && !(NAME_KEY.test(key) && PLAIN_NAME.test(value));
    if (blankAll || secretKey || looksLikeKey(value) || /\bmailto:[^\s@]*:[^\s@]*@/i.test(value) || /(?:^|\s)(?:\/\/)?(?!mailto:)[^\s/:@]+:[^\s/@]+@(?=[^\s/@])/i.test(value)) return this.blank(path);
    const url = redactUrl(value);
    if (maskSecrets(url ?? value, this.known) !== (url ?? value)) return this.blank(path);
    if (url !== null) {
      this.redacted.push(path);
      return url;
    }
    return value;
  }

  endpoint(value: unknown, path: string, paths: readonly string[]): string {
    let result = "";
    if (typeof value === "string") {
      try {
        const url = new URL(value);
        if (["https:", "http:"].includes(url.protocol)) {
          const suffix = [...paths].sort((a, b) => b.length - a.length)
            .find(p => p !== "/" && (url.pathname === p || url.pathname.startsWith(p + "/"))) ?? "";
          result = url.origin + suffix;
        }
      } catch { /* malformed destination remains blank */ }
    }
    if (result !== value) this.redacted.push(path);
    return result;
  }

  private args(list: unknown[], path: string, command: string): unknown[] {
    const out: unknown[] = [];
    let password = passwordCommand(command);
    for (let i = 0; i < list.length; i++) {
      const arg = list[i];
      const at = `${path}[${i}]`;
      if (typeof arg !== "string") throw new Error("Setup command arguments must be strings");
      const prev = i > 0 && typeof list[i - 1] === "string" ? list[i - 1] as string : "";
      const before = i > 1 && typeof list[i - 2] === "string" ? list[i - 2] as string : "";
      password ||= passwordCommand(prev);
      const eq = arg.indexOf("=");
      const flag = eq > 0 ? arg.slice(0, eq) : arg;
      const operand = eq > 0 ? arg.slice(eq + 1) : arg;
      const previousHeader = credentialHeader.test(prev) && prev.trimEnd().endsWith(":");
      const splitAuth = authHeader.test(prev) && authScheme.test(prev.slice(prev.indexOf(":") + 1).trim()) ||
        authHeader.test(before) && before.trimEnd().endsWith(":") && authScheme.test(prev);
      if (/^-u[^=:\s]+:/i.test(arg)) {
        this.redacted.push(at); out.push(this.value(arg.endsWith(":") ? arg.slice(0, 2) : arg.slice(0, arg.indexOf(":") + 1), at, "args", false));
      } else if (password && /^-p.+/.test(arg) && !/^-(?:pass|password|passphrase|pwd|pat|private-key)(?:=|$)/i.test(arg)) {
        this.redacted.push(at); out.push("-p");
      } else if (eq > 0 && safeOperand(flag, operand) || safeOperand(prev, arg)) {
        out.push(this.value(arg, at, "args", false));
      } else if (/^--user$/i.test(prev) || eq > 0 && /^--user$/i.test(flag)) {
        const combined = eq > 0 && /^--user$/i.test(flag);
        const user = combined ? operand : arg;
        const clean = userOperand(user, command);
        if (clean !== user) this.redacted.push(at);
        out.push(this.value(combined ? flag + "=" + clean : clean, at, "args", false));
      } else if (eq > 0 && arg.startsWith("-") && secretFlag(flag) && operand) {
        this.redacted.push(at); out.push(flag + "=");
      } else if (credentialHeader.test(arg) && arg.slice(arg.indexOf(":") + 1).trim() || splitAuth ||
          previousHeader && !(authHeader.test(prev) && authScheme.test(arg)) || secretFlag(prev) || password && prev === "-p") {
        out.push(this.blank(at));
      } else if (eq > 0 && arg.startsWith("-")) {
        out.push(flag + "=" + this.value(operand, at, "args", false));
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

function named(list: unknown, idKey: string, missing: (index: number) => void): Array<{ id: string; entry: Record<string, unknown> }> {
  if (!Array.isArray(list)) return [];
  const out: Array<{ id: string; entry: Record<string, unknown> }> = [];
  const seen = new Set<string>();
  for (const [index, raw] of list.entries()) {
    const entry = asObject(raw);
    const id = entry?.[idKey];
    if (entry && typeof id === "string" && id) {
      if (looksLikeKey(id)) throw new Error("Setup contains credential-bearing names");
      if (seen.has(id.toLowerCase())) throw new Error("Setup contains duplicate identities");
      seen.add(id.toLowerCase());
      out.push({ id, entry });
    } else missing(index);
  }
  return out;
}

export function buildShareableConfig(raw: Record<string, unknown>): ShareableConfig {
  assertBoundedSetupData(raw);
  const known: KnownSecret[] = [...knownSecretsFromEnv()];
  const gather = (value: unknown, key = "", blankAll = false, path = ""): void => {
    if (typeof value === "string" && value && (blankAll || invalidEnvName(key, value) || secretField(key, value, path) && !(NAME_KEY.test(key) && PLAIN_NAME.test(value)))) known.push({ value, label: "setup" });
    else if (Array.isArray(value)) for (const [index, item] of value.entries()) gather(item, key, blankAll, path + "[" + index + "]");
    else if (value !== null && typeof value === "object") for (const [k,v] of Object.entries(value)) gather(v, k, blankAll || (secretField(key, value, path) && !NAME_KEY.test(key)) || ALL_VALUES_MAPS.has(k.toLowerCase()), path + "." + k);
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
  const servers = named(asObject(raw.mcp)?.servers, "name", index => r.redacted.push("mcp.servers[" + index + "]"));
  if (servers.length > 0) {
    config.mcp = {
      servers: servers.map(({ id, entry }) => {
        const path = "mcp.servers[" + id + "]";
        const rest = { ...take(entry, ["name", "transport", "env", "disabledTools", "enabledTools"], path), enabled: false };
        const transport = entry.transport === undefined ? undefined : take(entry.transport, ["kind", "command", "args", "cwd", "url", "headers"], path + ".transport");
        const originalCommand = typeof transport?.command === "string" ? transport.command : "";
        if (transport) {
          for (const key of ["kind", "command", "cwd", "url"]) if (transport[key] !== undefined && typeof transport[key] !== "string") throw new Error("Invalid setup transport field");
          for (const key of ["command", "cwd"]) {
            if (typeof transport[key] === "string" && (key === "cwd" || (/\s/.test(transport[key] as string) && !/^[a-z]:\\(?:[\w.-][\w ().-]*\\)+[\w.-]+\.(?:exe|cmd)$/i.test(transport[key] as string)))) {
              transport[key] = ""; r.redacted.push(path + ".transport." + key);
            }
          }
          (rest as Record<string, unknown>).transport = transport;
        }
        if (transport && Object.hasOwn(transport, "url")) (rest as Record<string, unknown>).transport = { ...transport, url: r.endpoint(transport.url, "mcp.servers[" + id + "].transport.url", ["/mcp", "/sse"]) };
        for (const key of ["trust", "approval", "trustedReadOnlyTools", "localOnlyEgress"]) {
          if (Object.hasOwn(rest, key)) { delete (rest as Record<string, unknown>)[key]; r.redacted.push(`mcp.servers[${id}].${key}`); }
        }
        return r.value(rest, `mcp.servers[${id}]`, "", false, originalCommand);
      }),
    };
  }
  const providers = named(asObject(raw.llm)?.providers, "id", index => r.redacted.push("llm.providers[" + index + "]"));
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
            const pricing = take(item.pricing, ["input", "output", "cacheRead", "cacheWrite", "longContext", "serviceTierMultipliers"], path + ".userModels[" + i + "].pricing");
            if (pricing.longContext !== undefined) pricing.longContext = take(pricing.longContext, ["thresholdTokens", "input", "output", "cacheRead", "cacheWrite"], path + ".userModels[" + i + "].pricing.longContext");
            item.pricing = pricing;
          }
          return item;
        });
        for (const key of stripUnknownKeySources(rest)) r.redacted.push(`llm.providers[${id}].${key}`);
        for (const key of ["baseUrl", "url"]) {
          if (typeof rest[key] !== "string") continue;
          let paths: string[] = [];
          try {
            const origin = new URL(rest[key] as string).origin;
            paths = PROVIDER_PRESETS.filter(p => new URL(p.baseUrl).origin === origin)
              .map(p => new URL(p.baseUrl).pathname.replace(/\/$/, ""));
            if (rest.kind === "openrouter" && origin === "https://openrouter.ai") paths.push("/api");
            if (rest.kind === "gemini" && origin === "https://generativelanguage.googleapis.com") paths.push("/v1beta/openai");
            if (origin === "https://api.openai.com" || rest.kind === "llama-server") paths.push("/v1");
          } catch { /* invalid destinations were filtered above */ }
          rest[key] = r.endpoint(rest[key], path + "." + key, paths);
        }
        return r.value(rest, path, "", false);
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
