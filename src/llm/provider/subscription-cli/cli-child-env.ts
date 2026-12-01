import { posix, win32 } from "node:path";
import { getConfig } from "../../../config/index.js";
import { apiKeyCommandCredentials, isCliTelemetryOptOut, isCredentialAliasValue } from "../openai/api-key-command-credentials.js";
import { isSecretEnvName, markAgentToolChild } from "../../../sandbox/command-env.js";
import { MCP_INHERITED_ENV_VARS } from "../../../mcp/mcp-stdio-env.js";
import { withToolchainEnv, type ToolchainEnvOptions } from "../../../sandbox/command-toolchain-env.js";

// Vendor processes do not receive key-helper cloud/password-manager sign-ins.
// Keep the finite operating set separate from buildApiKeyCommandEnv passthrough.
const CLI_OPERATING_ENV = new Set([
  ...MCP_INHERITED_ENV_VARS,
  "PATH", "PATHEXT", "HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH",
  "SYSTEMROOT", "WINDIR", "COMSPEC", "APPDATA", "LOCALAPPDATA", "TMP", "TEMP", "TMPDIR",
  "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME",
  "LANG", "LANGUAGE", "LC_ALL", "LC_ADDRESS", "LC_COLLATE", "LC_CTYPE", "LC_IDENTIFICATION",
  "LC_MEASUREMENT", "LC_MESSAGES", "LC_MONETARY", "LC_NAME", "LC_NUMERIC", "LC_PAPER", "LC_TELEPHONE", "LC_TIME", "TZ",
  "TERM", "COLORTERM", "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "NO_COLOR", "FORCE_COLOR", "CLICOLOR", "CLICOLOR_FORCE", "COLUMNS", "LINES",
  "REQUESTS_CA_BUNDLE", "DBUS_SESSION_BUS_ADDRESS", "XDG_CONFIG_DIRS", "XDG_DATA_DIRS", "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE", "XDG_SESSION_DESKTOP",
  // Explicit non-secret configuration from the vendor environment references.
  // No CLAUDE_*, CODEX_* or authentication-prefix passthrough.
  "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_TMPDIR", "CLAUDE_CODE_SHELL", "CLAUDE_CODE_SHELL_PREFIX",
  "CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CODE_DEBUG_LOGS_DIR", "CLAUDE_CODE_DEBUG_LOG_LEVEL", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
  "ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "API_TIMEOUT_MS", "API_FORCE_IDLE_TIMEOUT", "BASH_DEFAULT_TIMEOUT_MS", "BASH_MAX_TIMEOUT_MS", "BASH_MAX_OUTPUT_LENGTH", "MAX_STRUCTURED_OUTPUT_RETRIES",
  "DISABLE_AUTOUPDATER", "DISABLE_UPDATES", "DISABLE_TELEMETRY", "DISABLE_ERROR_REPORTING", "DO_NOT_TRACK",
  "CODEX_HOME", "CODEX_SQLITE_HOME", "CODEX_CA_CERTIFICATE", "RUST_LOG",
  "CLAUDE_CODE_GIT_BASH_PATH", "NODE_USE_SYSTEM_CA", "CURL_CA_BUNDLE", "GIT_SSL_CAINFO", "NPM_CONFIG_CAFILE", "EDITOR", "GNUPGHOME", "GPG_TTY",
  "NODE_OPTIONS",
  "CLAUDE_CODE_USE_BEDROCK", "AWS_REGION", "AWS_PROFILE", "KUBECONFIG", "VOLTA_HOME", "NVM_DIR", "PNPM_HOME", "PWD", "HOSTNAME", "NPM_CONFIG_PROXY",
  "AWS_DEFAULT_REGION", "ANTHROPIC_VERTEX_PROJECT_ID", "CLOUD_ML_REGION", "AWS_CONFIG_FILE", "NPM_CONFIG_HTTPS_PROXY", "NPM_CONFIG_NOPROXY", "NPM_CONFIG_REGISTRY",
]);
const CLI_PROXY_ENV = new Set(["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"]);
const NPM_URL_ENV = new Set(["NPM_CONFIG_PROXY", "NPM_CONFIG_HTTPS_PROXY", "NPM_CONFIG_REGISTRY"]);

function admittedNodeOptions(value: string): string | undefined {
  const words = value.trim().split(/\s+/);
  const normalized: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (word === "--use-system-ca" || /^--max-old-space-size=\d+$/.test(word)) { normalized.push(word); continue; }
    if (word === "--max-old-space-size" && /^\d+$/.test(words[i + 1] ?? "")) { normalized.push(`${word}=${words[++i]}`); continue; }
    return undefined;
  }
  return normalized.join(" ");
}

function hasUrlCredentials(value: string): boolean {
  try { const url = new URL(value); return !!(url.username || url.password); }
  catch { return /[a-z][a-z0-9+.-]*:\/\/[^/\s]*@/i.test(value); }
}

function proxyCarriesBlockedSecret(value: string, blocked: ReadonlySet<string>): boolean {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`);
    const raw = [url.username, url.password, url.pathname, url.search, url.hash];
    const stages = [raw, raw.map(part => decodeURIComponent(part))];
    for (let pass = 1; pass < 5; pass++) {
      const previous = stages.at(-1)!;
      // A decoded literal '%' is valid proxy auth; decode only remaining escapes.
      const next = previous.map(part => part.replace(/(?:%[0-9a-f]{2})+/gi, escapes => Buffer.from(escapes.replaceAll("%", ""), "hex").toString("utf8")));
      if (next.every((part, index) => part === previous[index])) break;
      stages.push(next);
    }
    // Residual escapes (including %25) at the bound need another decode.
    if (stages.length === 6 && stages.at(-1)!.some(part => /%[0-9a-f]{2}/i.test(part))) return true;
    const content = [...stages.flat(), ...stages.map(parts => `${parts[0]}:${parts[1]}`)];
    return [...blocked].some(secret => secret.length > 0 && (url.hostname.toLowerCase().includes(secret.toLowerCase()) || content.some(part => part.includes(secret))));
  } catch {
    // Ambiguous/malformed proxy content cannot establish independent routing/auth.
    return true;
  }
}

function withoutNoProxyUserinfo(value: string): string {
  return value.split(",").map(entry => {
    const at = entry.lastIndexOf("@");
    if (at < 0) return entry;
    const prefix = /^(\s*(?:[a-z][a-z0-9+.-]*:\/\/)?)/i.exec(entry)?.[0] ?? "";
    return prefix + entry.slice(at + 1);
  }).join(",");
}

function noProxyCarriesBlockedSecret(value: string, blocked: ReadonlySet<string>): boolean {
  try {
    const decoded = decodeURIComponent(value);
    return [...blocked].some(secret => secret.length > 0 && decoded.includes(secret));
  } catch { return true; }
}

/**
 * A vendor CLI receives only explicitly named operating/proxy variables
 * and its trusted adapter's own subscription token. Configured credentials,
 * their aliases and adapter billing exclusions remain stronger. Only proxy
 * variables may carry URL userinfo, including authenticated HTTPS_PROXY.
 * This does not confine
 * files the executable can read with the user's OS permissions.
 *
 * The agent's environment is not the user's shell. It carries the keys
 * of every other provider configured here — the `anthropic` provider's
 * `ANTHROPIC_API_KEY` from `.env` among them — and `claude` prefers an
 * API key it finds in its environment over the subscription it is
 * signed in with. Inherited untouched, a user who picked "Claude Code
 * subscription" was billed per token on that key, or saw the turn fail
 * with "credit balance too low" on an account they never meant to use.
 * Someone who wants API billing has the provider for that.
 *
 * Matched without regard to case: Windows environment names are
 * case-insensitive, so `Anthropic_Api_Key` reaches the CLI as the same
 * variable.
 */
export function cliChildEnv(
  strip: readonly string[] | undefined,
  base: NodeJS.ProcessEnv = process.env,
  trustedSubscription?: "claude" | "codex",
): NodeJS.ProcessEnv {
  const drop = new Set(strip?.map((key) => key.toUpperCase()));
  const env: NodeJS.ProcessEnv = {};
  const credentials = apiKeyCommandCredentials(getConfig());
  const excluded = new Set(credentials.names?.map(name => name.toUpperCase()));
  const ownToken = trustedSubscription === "claude" ? "CLAUDE_CODE_OAUTH_TOKEN" : undefined;
  const blockedValues = new Set(credentials.values?.filter(Boolean));
  for (const [key, value] of Object.entries(base)) {
    if (value && (excluded.has(key.toUpperCase()) || isSecretEnvName(key) && key.toUpperCase() !== ownToken)) blockedValues.add(value);
  }
  for (const [key, value] of Object.entries(base)) {
    const name = key.toUpperCase();
    if (value === undefined || value.startsWith("()") || drop.has(name) || excluded.has(name) ||
        !isCliTelemetryOptOut(name) && isCredentialAliasValue(value) && blockedValues.has(value)) continue;
    if (!CLI_OPERATING_ENV.has(name) && !CLI_PROXY_ENV.has(name) && name !== ownToken) continue;
    const nodeOptions = name === "NODE_OPTIONS" ? admittedNodeOptions(value) : value;
    if (nodeOptions === undefined) continue;
    const noProxy = name === "NO_PROXY" || name === "NPM_CONFIG_NOPROXY";
    if (!CLI_PROXY_ENV.has(name) && !noProxy && hasUrlCredentials(value)) continue;
    if (NPM_URL_ENV.has(name) && (hasUrlCredentials(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`) || proxyCarriesBlockedSecret(value, blockedValues))) continue;
    const forwarded = noProxy ? withoutNoProxyUserinfo(value) : nodeOptions;
    if (noProxy ? noProxyCarriesBlockedSecret(forwarded, blockedValues) : CLI_PROXY_ENV.has(name) && proxyCarriesBlockedSecret(value, blockedValues)) continue;
    if (!isCliTelemetryOptOut(name) && isCredentialAliasValue(forwarded) && blockedValues.has(forwarded)) continue;
    env[name === ownToken ? ownToken : key] = forwarded;
  }
  return markAgentToolChild(env, base);
}

/**
 * Put the folder of an absolutely pathed CLI on the child's PATH
 * (ATO-756).
 *
 * The desktop saves `subscriptionCli.binPath` when it finds the CLI in a
 * folder the app's own PATH lacks (an app opened from the Dock gets
 * `/usr/bin:/bin:/usr/sbin:/sbin`). An npm-installed `claude` or `codex`
 * is a `#!/usr/bin/env node` script, and the `node` it needs sits in that
 * same folder (Homebrew, Volta, a global npm prefix); without it the
 * spawn dies with "env: node: No such file or directory". Appended, never
 * prepended, so nothing already on PATH is shadowed. A bare name is left
 * alone: PATH already found it.
 */
export function withBinaryDirOnPath(
  env: NodeJS.ProcessEnv,
  binary: string,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const path = platform === "win32" ? win32 : posix;
  if (!path.isAbsolute(binary)) return env;
  const dir = path.dirname(binary);
  const key =
    Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  const sep = platform === "win32" ? ";" : ":";
  const current = env[key] ?? "";
  const dirs = current.split(sep);
  if (dirs.includes(dir)) return env;
  return { ...env, [key]: current ? `${current}${sep}${dir}` : dir };
}

/**
 * Append the toolchain folders a desktop-launched agent misses to the
 * child's PATH (ATO-1679), the same ones an agent shell command already
 * gets (`withToolchainEnv`, ATO-1252): nvm's default Node, Volta, asdf
 * and mise shims, `/etc/paths.d`, Homebrew and the rest.
 *
 * An app opened from the Dock starts with `/usr/bin:/bin:/usr/sbin:/sbin`
 * plus a short list of installer folders. A Claude Code or Codex
 * installed with npm is a `#!/usr/bin/env node` script, and when its
 * `node` lives under nvm the CLI died with exit 127 ("env: node: No such
 * file or directory", CLI-E4) although the person's terminal runs it.
 * The same PATH is where spawn looks a bare `claude` up, so a CLI that
 * only lives in one of these folders stops reading as "not installed".
 *
 * Only PATH is taken from the widened environment, and only appended:
 * anything already on PATH keeps winning. Windows apps get the user's
 * full PATH, so it is left alone there.
 */
export function withToolchainPath(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  options: Omit<ToolchainEnvOptions, "platform"> = {},
): NodeJS.ProcessEnv {
  if (platform === "win32") return env;
  const widened = withToolchainEnv(env, { ...options, platform }).PATH;
  if (widened === undefined || widened === env.PATH) return env;
  return { ...env, PATH: widened };
}

/**
 * Compose the finite vendor environment with an explicit trusted adapter,
 * then append the absolute binary's folder and the toolchain folders.
 * The existing PATH keeps precedence; only PATH is taken from widening.
 */
export function cliSpawnEnv(
  strip: readonly string[] | undefined,
  binary: string,
  platform: NodeJS.Platform = process.platform,
  trustedSubscription?: "claude" | "codex",
): NodeJS.ProcessEnv {
  return withToolchainPath(withBinaryDirOnPath(cliChildEnv(strip, process.env, trustedSubscription), binary, platform), platform);
}
