import { expect, it } from "vitest";
import { buildShareableConfig } from "./redact-setup-config.js";
import { BUNDLE_FORMAT, BUNDLE_VERSION, manifestProblem } from "./setup-bundle-format.js";

const provider = (extra: Record<string, unknown>) => ({ llm: { providers: [
  { id: "p", kind: "openai-compatible", baseUrl: "https://api.openai.com/v1", ...extra },
] } });
const getProvider = (raw: Record<string, unknown>) =>
  (buildShareableConfig(raw).config.llm as { providers: Record<string, unknown>[] }).providers[0]!;
const mcp = (transport: Record<string, unknown>, extra = {}) => ({ mcp: { servers: [{ name: "s", transport, ...extra }] } });
const getServer = (raw: Record<string, unknown>) =>
  (buildShareableConfig(raw).config.mcp as { servers: Record<string, any>[] }).servers[0]!;

it.each(["api_token", "auth_token", "x-auth-token", "refresh_token", "session_token", "jwt", "signature", "auth"])("blanks free-map secret key %s", key => {
  for (const extra of [{ extraBody: { [key]: "opaque-private-value" } },
    { providerPreferences: { nested: { [key]: "opaque-private-value" } } },
    { userModels: [{ id: "model", params: { [key]: "opaque-private-value" } }] }]) {
    expect(JSON.stringify(buildShareableConfig(provider(extra)))).not.toContain("opaque-private-value");
  }
});
it.each(["--cookie", "--session", "--pwd", "--passphrase", "--sig", "-u"])("blanks the %s argv operand", flag => {
  const entry = getServer(mcp({ kind: "stdio", command: "mcp-server", args: [flag, "opaque-user:opaque-pass"] }));
  expect(entry.transport.args).toEqual([flag, ""]);
});
it("blanks a combined short password flag", () => {
  const entry = getServer(mcp({ kind: "stdio", command: "mcp-server", args: ["-pOPAQUE_PRIVATE_VALUE"] }));
  expect(entry.transport.args).toEqual(["-p"]);
});
it.each(["baseUrl", "url"])("normalizes and bounds preset %s paths", field => {
  expect(getProvider(provider({ [field]: "HTTPS://API.OPENAI.COM:443/v1/private-account" }))[field]).toBe("https://api.openai.com/v1");
});
it.each(["/mcp", "/sse"])("preserves the known MCP endpoint %s", path => {
  expect(getServer(mcp({ kind: "sse", url: "https://example.test" + path + "?secret=value#fragment" })).transport.url).toBe("https://example.test" + path);
});
it("preserves llama-server v1 without carrying a private suffix", () => {
  expect(getProvider(provider({ kind: "llama-server", baseUrl: "http://127.0.0.1:8080/v1" })).baseUrl).toBe("http://127.0.0.1:8080/v1");
  expect(getProvider(provider({ kind: "llama-server", baseUrl: "http://127.0.0.1:8080/v1/private" })).baseUrl).toBe("http://127.0.0.1:8080/v1");
});
it("preserves disabledTools and enabledTools while disarming the server", () => {
  const entry = getServer(mcp({ kind: "stdio", command: "mcp-server" }, { enabled: true, trust: "trusted", disabledTools: ["write"], enabledTools: ["read"] }));
  expect(entry).toMatchObject({ enabled: false, disabledTools: ["write"], enabledTools: ["read"] });
  expect(entry).not.toHaveProperty("trust");
});
it("keeps mailto prose but blanks scheme-less userinfo", () => {
  const raw = { agent: { personas: { definitions: { p: { instructions: "Use mailto:me@x.com to contact the project." } } } } };
  expect(buildShareableConfig(raw).config.agent).toMatchObject(raw.agent);
  const secret = provider({ extraBody: { endpoint: "user:pass@example.test" } });
  expect(JSON.stringify(buildShareableConfig(secret))).not.toContain("user:pass");
});
it("blanks inline command arguments and personal cwd", () => {
  const entry = getServer(mcp({ kind: "stdio", command: "mcp-server --token=OPAQUE", cwd: "/Users/private/work" }));
  expect(entry.transport).toMatchObject({ command: "", cwd: "" });
});
it("blanks an unrecognized header-name value", () => {
  expect(getProvider(provider({ apiKeyHeader: "OPAQUEUPPERCASEVALUE" })).apiKeyHeader).toBe("");
});
it("blanks token-like uppercase values under free-map Env names", () => {
  const entry = getProvider(provider({ extraBody: { authEnv: "OPAQUEUPPERCASEVALUE" } }));
  expect(entry.extraBody).toEqual({ authEnv: "" });
});
it("records a missing MCP identity instead of silently omitting it", () => {
  const result = buildShareableConfig({ mcp: { servers: [{ transport: { kind: "stdio", command: "mcp-server" } }] } });
  expect(result.redacted).toContain("mcp.servers[0]");
});
it("includes the userModels index in pricing redactions", () => {
  const result = buildShareableConfig(provider({ userModels: [{ id: "model", pricing: { input: 1, privateNote: "omit" } }] }));
  expect(result.redacted).toContain("llm.providers[p].userModels[0].pricing.privateNote");
});

const manifest = () => ({ format: BUNDLE_FORMAT, version: BUNDLE_VERSION, createdAt: "2026-12-07T00:00:00Z", appVersion: null,
  contents: { skills: [], agents: [], mcpServers: [], providers: [], personas: [], memory: false }, redacted: [], leftOut: [], files: [{ path: "config.json", size: 1 }] });
it.each(["mcpServers", "providers", "personas"])("validates manifest %s names", field => {
  for (const name of ["../escape", "bad\u0000name"]) {
    const raw = manifest();
    expect(manifestProblem({ ...raw, contents: { ...raw.contents, [field]: [name] } })).not.toBeNull();
  }
});
it.each(["redacted", "leftOut"])("rejects traversal and controls in %s metadata", field => {
  for (const value of ["../escape", "bad\u0000value"]) expect(manifestProblem({ ...manifest(), [field]: [value] })).not.toBeNull();
});

it.each([
  ["openrouter", "https://openrouter.ai/api"],
  ["gemini", "https://generativelanguage.googleapis.com/v1beta/openai"],
  ["anthropic", "https://api.anthropic.com"],
  ["aimlapi", "https://api.aimlapi.com"],
])("keeps the fixed native %s endpoint", (kind, baseUrl) => {
  expect(getProvider(provider({ kind, baseUrl })).baseUrl).toBe(baseUrl);
});
it.each(["-port=8080", "-path", "-project", "-prefix", "-profile"])("preserves Go flag %s", flag => {
  expect(getServer(mcp({ args: [flag, "dev"] })).transport.args).toEqual([flag, "dev"]);
});
it.each([["-uuser:opaque-fixture"], ["--user", "user:opaque-fixture"], ["-H", "Authorization: Token opaque-fixture"]])("omits credential operand %s", (...args) => {
  expect(JSON.stringify(getServer(mcp({ args })))).not.toContain("opaque-fixture");
});
it("omits password-bearing mailto", () => {
  expect(getProvider(provider({ extraBody: { note: "Use mailto:admin:opaque-fixture@db.local" } })).extraBody).toEqual({ note: "" });
});
it("preserves noncredential metadata and still masks known values there", () => {
  const params = { token_limit: 42, session_id: "fixture-id" };
  expect(getProvider(provider({ userModels: [{ params }], extraBody: { session: "default" } }))).toMatchObject({
    userModels: [{ params }], extraBody: { session: "default" },
  });
  expect(getProvider(provider({ apiKey: "KnownFixture-908435", extraBody: { session: "KnownFixture-908435" } })).extraBody).toEqual({ session: "" });
});
it("preserves the Azure subscription header name", () => {
  expect(getProvider(provider({ apiKeyHeader: "Ocp-Apim-Subscription-Key" })).apiKeyHeader).toBe("Ocp-Apim-Subscription-Key");
});
it("preserves a Windows executable path containing spaces", () => {
  const command = "C:\\Program Files\\nodejs\\node.exe";
  expect(getServer(mcp({ kind: "stdio", command })).transport.command).toBe(command);
});
