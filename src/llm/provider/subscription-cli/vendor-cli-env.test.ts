import { afterEach, expect, it, vi } from "vitest";
import { cliChildEnv } from "./cli-child-env.js";
import { buildApiKeyCommandEnv } from "../openai/api-key-command-env.js";

const config = vi.hoisted(() => ({ llm: { providers: [] as Array<{ apiKeyEnvVar?: string; apiKey?: string }> } }));
vi.mock("../../../config/index.js", () => ({ getConfig: () => config }));
afterEach(() => { config.llm.providers = []; });
const secrets = {
  AWS_ACCESS_KEY_ID: "aws-id-sentinel", AWS_SESSION_TOKEN: "aws-session-sentinel", AWS_SECRET_ACCESS_KEY: "aws-secret-sentinel",
  AZURE_CLIENT_SECRET: "azure-sentinel", VAULT_TOKEN: "vault-sentinel", OP_SESSION_fixture: "op-session-sentinel",
  OP_SERVICE_ACCOUNT_TOKEN: "op-service-sentinel", BW_SESSION: "bw-sentinel", CLOUDSDK_AUTH_ACCESS_TOKEN: "gcloud-sentinel",
  GOOGLE_APPLICATION_CREDENTIALS: "google-path-sentinel", OPENAI_API_KEY: "openai-sentinel", ANTHROPIC_API_KEY: "anthropic-sentinel",
};
const operating = {
  Path: "path-sentinel", HOME: "home-sentinel", USERPROFILE: "profile-sentinel", SystemRoot: "root-sentinel", ComSpec: "shell-sentinel",
  PATHEXT: "extensions-sentinel", APPDATA: "appdata-sentinel", LOCALAPPDATA: "localappdata-sentinel", TMP: "tmp-sentinel",
  XDG_CONFIG_HOME: "xdg-sentinel", LANG: "lang-sentinel", LC_ALL: "locale-sentinel", LC_MESSAGES: "messages-sentinel",
  TERM: "term-sentinel", COLORTERM: "color-sentinel", NO_COLOR: "no-color-sentinel",
};
for (const vendor of ["claude", "codex", undefined] as const) {
  it(`gives ${vendor} only explicitly admitted operating values and its own subscription token`, () => {
    const base = { ...operating, ...secrets, CLAUDE_CODE_OAUTH_TOKEN: "claude-sentinel", ORDINARY: "ordinary-sentinel", NODE_OPTIONS: "node-options-sentinel", LC_INVENTED: "fake-locale-sentinel" };
    const env = cliChildEnv([], base, vendor);
    expect(env).toMatchObject(operating);
    for (const name of [...Object.keys(secrets), "ORDINARY", "NODE_OPTIONS", "LC_INVENTED"]) expect(env[name], name).toBeUndefined();
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe(vendor === "claude" ? "claude-sentinel" : undefined);
    expect(env.ATOMIC_AGENT_TOOL_CHILD).toBe("1");
    expect(base).toMatchObject(secrets);
  });
}
it("preserves helper sign-in exceptions independently of vendor CLI policy", () => {
  const env = buildApiKeyCommandEnv(secrets);
  for (const name of ["AWS_SESSION_TOKEN", "AWS_SECRET_ACCESS_KEY", "AZURE_CLIENT_SECRET", "VAULT_TOKEN", "OP_SESSION_fixture", "BW_SESSION"]) expect(env[name]).toBe(secrets[name as keyof typeof secrets]);
});
it.each(["HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "ALL_PROXY", "all_proxy"])("restores authenticated %s only for the vendor CLI", name => {
  const proxy = "http://proxy-user:proxy-password-sentinel@proxy.invalid:8080";
  const base = { PATH: "path-sentinel", [name]: proxy, DATABASE_URL: proxy, NO_PROXY: "localhost,127.0.0.1" };
  expect(cliChildEnv([], base, "claude")).toMatchObject({ [name]: proxy, NO_PROXY: base.NO_PROXY });
  expect(cliChildEnv([], base, "codex")[name]).toBe(proxy);
  expect(cliChildEnv([], base, "claude").DATABASE_URL).toBeUndefined();
  expect(buildApiKeyCommandEnv(base)[name]).toBeUndefined();
});
it("keeps explicit exclusions, configured credential names and value aliases ahead of admission", () => {
  const base = { PATH: "path-sentinel", HOME: "credential-sentinel", HTTPS_PROXY: "http://u:p@proxy.invalid", CLAUDE_CODE_OAUTH_TOKEN: "token-sentinel", TERM: "cloud-sentinel", AWS_SESSION_TOKEN: "cloud-sentinel" };
  config.llm.providers = [{ apiKeyEnvVar: "https_proxy", apiKey: "credential-sentinel" }, { apiKeyEnvVar: "claude_code_oauth_token" }];
  const env = cliChildEnv(["pAtH"], base, "claude");
  for (const name of ["PATH", "HOME", "HTTPS_PROXY", "CLAUDE_CODE_OAUTH_TOKEN", "TERM"]) expect(env[name], name).toBeUndefined();
});
