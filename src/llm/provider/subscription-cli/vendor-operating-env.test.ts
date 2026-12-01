import { afterEach, expect, it, vi } from "vitest";
import { cliChildEnv } from "./cli-child-env.js";
import { buildApiKeyCommandEnv } from "../openai/api-key-command-env.js";
import { claudeSignedInFromFiles } from "./subscription-cli-status.js";
import { MCP_INHERITED_ENV_VARS } from "../../../mcp/mcp-stdio-env.js";

const config = vi.hoisted(() => ({ llm: { providers: [] as Array<{ apiKeyEnvVar?: string; apiKey?: string }> } }));
vi.mock("../../../config/index.js", () => ({ getConfig: () => config }));
afterEach(() => { config.llm.providers = []; });
const additional = [
  "CLAUDE_CONFIG_DIR", "CODEX_HOME", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE",
  "SHELL", "USER", "LOGNAME", "XDG_RUNTIME_DIR", "XDG_CONFIG_DIRS", "XDG_DATA_DIRS", "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE", "XDG_SESSION_DESKTOP",
  "DBUS_SESSION_BUS_ADDRESS", "DISPLAY", "WAYLAND_DISPLAY", "SSH_AUTH_SOCK",
  "CLAUDE_CODE_TMPDIR", "CLAUDE_CODE_SHELL", "CLAUDE_CODE_SHELL_PREFIX", "CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CODE_DEBUG_LOGS_DIR", "CLAUDE_CODE_DEBUG_LOG_LEVEL",
  "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "API_TIMEOUT_MS", "API_FORCE_IDLE_TIMEOUT", "BASH_DEFAULT_TIMEOUT_MS", "BASH_MAX_TIMEOUT_MS", "BASH_MAX_OUTPUT_LENGTH", "MAX_STRUCTURED_OUTPUT_RETRIES",
  "DISABLE_AUTOUPDATER", "DISABLE_UPDATES", "DISABLE_TELEMETRY", "DISABLE_ERROR_REPORTING", "DO_NOT_TRACK",
  "CODEX_SQLITE_HOME", "CODEX_CA_CERTIFICATE", "RUST_LOG",
  "CLAUDE_CODE_GIT_BASH_PATH", "NODE_USE_SYSTEM_CA", "CURL_CA_BUNDLE", "GIT_SSL_CAINFO", "npm_config_cafile", "EDITOR", "GNUPGHOME", "GPG_TTY",
  "CLAUDE_CODE_USE_BEDROCK", "AWS_REGION", "AWS_PROFILE", "KUBECONFIG", "VOLTA_HOME", "NVM_DIR", "PNPM_HOME", "PWD", "HOSTNAME",
  "AWS_DEFAULT_REGION", "ANTHROPIC_VERTEX_PROJECT_ID", "CLOUD_ML_REGION", "AWS_CONFIG_FILE",
];
const variables = [...new Set([...MCP_INHERITED_ENV_VARS, ...additional])];
for (const vendor of ["claude", "codex"] as const) it.each(variables)(`${vendor} retains main's non-secret operating value: %s`, name => {
  const base = { [name]: `synthetic-${name.toLowerCase()}` };
  expect(buildApiKeyCommandEnv(base)[name]).toBe(base[name]);
  expect(cliChildEnv([], base, vendor)[name]).toBe(base[name]);
});
it.each(["1", "true", "00000001"])("retains ordinary operating switches when a credential has value %s", value => {
  config.llm.providers = [{ apiKey: value }];
  const env = cliChildEnv([], { OPENAI_API_KEY: value, CLAUDE_CONFIG_DIR: value, NODE_USE_SYSTEM_CA: "1", DISABLE_TELEMETRY: "1" }, "claude");
  expect(env).toMatchObject({ CLAUDE_CONFIG_DIR: value, NODE_USE_SYSTEM_CA: "1", DISABLE_TELEMETRY: "1" });
  expect(env.OPENAI_API_KEY).toBeUndefined();
});
it.each(["ANTHROPIC_BASE_URL", "OPENAI_BASE_URL"])("keeps provider endpoint overrides excluded: %s", name => {
  for (const value of ["https://vendor.invalid", "https://user:sentinel@vendor.invalid"]) expect(cliChildEnv([], { [name]: value }, "claude")[name]).toBeUndefined();
});
for (const vendor of ["claude", "codex"] as const) it.each(["http://proxy.invalid:8080", "proxy.invalid:8080"])(`${vendor} retains npm_config_proxy without userinfo: %s`, value => {
  expect(cliChildEnv([], { npm_config_proxy: value }, vendor).npm_config_proxy).toBe(value);
});
it.each(["http://user:sentinel@proxy.invalid:8080", "user:sentinel@proxy.invalid:8080"])("excludes npm proxy userinfo: %s", value => {
  expect(cliChildEnv([], { npm_config_proxy: value }, "claude").npm_config_proxy).toBeUndefined();
});
it("excludes the credential-file selector and cloud keys while restoring ordinary cloud settings", () => {
  const base = { AWS_REGION: "synthetic-region", AWS_PROFILE: "synthetic-profile", GOOGLE_APPLICATION_CREDENTIALS: "/synthetic/credential-file.json", AWS_SECRET_ACCESS_KEY: "synthetic-secret", AWS_SESSION_TOKEN: "synthetic-session" };
  const env = cliChildEnv([], base, "claude");
  expect(env).toMatchObject({ AWS_REGION: base.AWS_REGION, AWS_PROFILE: base.AWS_PROFILE });
  for (const name of ["GOOGLE_APPLICATION_CREDENTIALS", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) expect(env[name]).toBeUndefined();
});
for (const vendor of ["claude", "codex"] as const) it.each([
  ["npm_config_https_proxy", "http://proxy.invalid:8080"],
  ["npm_config_noproxy", "localhost,.internal"],
  ["npm_config_registry", "https://registry.invalid/synthetic"],
])(`${vendor} retains ordinary npm selector %s`, (name, value) => {
  expect(cliChildEnv([], { [name]: value }, vendor)[name]).toBe(value);
});
for (const name of ["npm_config_https_proxy", "npm_config_registry"]) it.each(["http://user:sentinel@host.invalid", "user:sentinel@host.invalid"])(`excludes userinfo in ${name}: %s`, value => {
  expect(cliChildEnv([], { [name]: value }, "claude")[name]).toBeUndefined();
});
it("sanitizes npm noproxy userinfo while preserving its destinations", () => {
  expect(cliChildEnv([], { npm_config_noproxy: "localhost,http://user:sentinel@host.invalid,user:sentinel@.internal" }, "claude").npm_config_noproxy).toBe("localhost,http://host.invalid,.internal");
});
it("uses the same Claude config root for file status and the spawned environment", () => {
  const base = { HOME: "/synthetic/home", CLAUDE_CONFIG_DIR: "/synthetic/claude" };
  const status = (env: NodeJS.ProcessEnv) => claudeSignedInFromFiles({ platform: "linux", env, home: base.HOME, exists: path => path === "/synthetic/claude/.credentials.json", readText: () => null });
  expect(status(base)).toBe(true);
  expect(status(cliChildEnv([], base, "claude"))).toBe(true);
});
it("keeps configured secrets, aliases, arbitrary names and function exports excluded", () => {
  config.llm.providers = [{ apiKeyEnvVar: "CODEX_HOME", apiKey: "credential-sentinel" }];
  const base = { CODEX_HOME: "/synthetic/private", CLAUDE_CONFIG_DIR: "credential-sentinel", SHELL: "() { synthetic; }", AWS_SECRET_ACCESS_KEY: "aws-sentinel", VAULT_TOKEN: "vault-sentinel", GITHUB_TOKEN: "github-sentinel", CLAUDE_CODE_NEW_SECRET: "new-sentinel", ORDINARY: "ordinary-sentinel" };
  const env = cliChildEnv([], base, "claude");
  for (const name of Object.keys(base)) expect(env[name], name).toBeUndefined();
});
