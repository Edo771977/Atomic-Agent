import { posix, win32 } from "node:path";
import { getConfig } from "../../../config/index.js";
import { buildApiKeyCommandEnv } from "../openai/api-key-command-env.js";
import { apiKeyCommandCredentials } from "../openai/api-key-command-credentials.js";

/**
 * A vendor CLI receives the credential helper's filtered environment,
 * then loses adapter-specific billing overrides. A trusted adapter may
 * restore only its own subscription token, subject to those exclusions.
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
  for (const [key, value] of Object.entries(buildApiKeyCommandEnv(base, credentials))) {
    if (!drop.has(key.toUpperCase())) env[key] = value;
  }
  const ownToken = trustedSubscription === "claude" ? "CLAUDE_CODE_OAUTH_TOKEN" : undefined;
  if (ownToken && !drop.has(ownToken) && !credentials.names?.some(name => name.toUpperCase() === ownToken)) {
    const value = Object.entries(base).find(([key]) => key.toUpperCase() === ownToken)?.[1];
    if (value && !credentials.values?.includes(value) && !/[a-z][a-z0-9+.-]*:\/\/[^/\s]*@/i.test(value)) env[ownToken] = value;
  }
  return env;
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
