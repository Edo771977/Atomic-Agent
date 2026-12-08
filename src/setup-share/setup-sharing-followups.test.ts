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
  const entry = getServer(mcp({ kind: "stdio", command: "mysql", args: ["-pOPAQUE_PRIVATE_VALUE"] }));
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


const cleanArgs = (args: string[], command = "mcp-server"): string[] =>
  getServer(mcp({ kind: "stdio", command, args })).transport.args;
it.each(["-url=http://localhost:8080/mcp", "-upstream=127.0.0.1:9000", "-uri=redis://localhost:6379",
  "-unix=/tmp/a:b", "-user-agent=x:y", "-update=a:b"])("keeps equals-bearing u flag %s", flag => {
  expect(cleanArgs([flag])).toEqual([flag]);
});
it.each(["-uri:opaque-review-secret", "-url:opaque-review-secret", "-uuser:opaque-review-secret"])("keeps only the credential prefix of %s", flag => {
  expect(cleanArgs([flag])).toEqual([flag.slice(0, flag.indexOf(":") + 1)]);
});
it("keeps pip --user as a switch without consuming the package", () => {
  expect(cleanArgs(["install", "--user", "requests"], "pip")).toEqual(["install", "--user", "requests"]);
});
it("keeps docker numeric user and group", () => {
  expect(cleanArgs(["run", "--user", "1000:1000"], "docker")).toEqual(["run", "--user", "1000:1000"]);
});
it.each([["--user", "user:opaque-review-secret"], ["--user=user:opaque-review-secret"]])("keeps user while dropping the password in %s", (...args) => {
  expect(cleanArgs(args, "curl")).toEqual(args.length === 2 ? ["--user", "user:"] : ["--user=user:"]);
});
it.each(["-proxy=http://localhost:8080", "-pprof", "-pid", "-parallel=4", "-Port=8080"])("keeps non-password p flag %s", flag => {
  expect(cleanArgs([flag])).toEqual([flag]);
});
it("keeps a proxy flag and redacts its separate URL userinfo", () => {
  expect(cleanArgs(["-proxy", "http://u:pw@h"])).toEqual(["-proxy", "http://h/"]);
});
it("keeps a proxy equals flag and redacts inline URL userinfo", () => {
  expect(cleanArgs(["-proxy=http://u:pw@h"])).toEqual(["-proxy=http://h/"]);
});
it.each(["mysql", "mariadb", "mysqldump", "mysqladmin", "C:\\Program Files\\MariaDB\\mariadb.exe"])("redacts the combined password only for %s", command => {
  expect(cleanArgs(["-popaque-review-secret"], command)).toEqual(["-p"]);
});
it("keeps a non-password command's combined p argument", () => {
  expect(cleanArgs(["-p8080"], "docker")).toEqual(["-p8080"]);
});
it.each([
  ["raw Authorization", ["-H", "Authorization: opaque-review-secret"]],
  ["split Authorization Token", ["-H", "Authorization: Token", "opaque-review-secret"]],
  ["three-piece Authorization", ["-H", "Authorization:", "Token", "opaque-review-secret"]],
  ["X-API-Key header", ["-H", "X-API-Key: opaque-review-secret"]],
  ["api-key header", ["-H", "api-key: opaque-review-secret"]],
  ["x-goog-api-key header", ["-H", "x-goog-api-key: opaque-review-secret"]],
  ["proxy-user operand", ["--proxy-user", "user:opaque-review-secret"]],
  ["proxy-user equals", ["--proxy-user=user:opaque-review-secret"]],
  ["oauth2-bearer operand", ["--oauth2-bearer", "opaque-review-secret"]],
  ["pass operand", ["--pass", "opaque-review-secret"]],
  ["db-pass operand", ["--db-pass", "opaque-review-secret"]],
  ["key operand", ["--key", "opaque-review-secret"]],
] as const)("redacts %s", (_name, args) => {
  expect(JSON.stringify(cleanArgs([...args], "curl"))).not.toContain("opaque-review-secret");
});
it.each(["extraBody", "providerPreferences"])("does not exempt nested %s.params.session_id", field => {
  expect(getProvider(provider({ [field]: { params: { session_id: "opaque-review-secret" } } }))[field]).toEqual({ params: { session_id: "" } });
});
it("does not gather a benign userModels session identifier as a credential", () => {
  const raw = { ...provider({ userModels: [{ params: { session_id: "review-session-314159" } }] }),
    agent: { personas: { definitions: { p: { instructions: "Document review-session-314159 in the project." } } } } };
  expect(buildShareableConfig(raw).config.agent).toEqual({ personas: { projects: {}, definitions: raw.agent.personas.definitions } });
});
it.each(["node.exe", "npx.cmd"])("keeps a Windows Program Files (x86) executable %s", executable => {
  const command = "C:\\Program Files (x86)\\nodejs\\" + executable;
  expect(getServer(mcp({ kind: "stdio", command })).transport.command).toBe(command);
});
it("keeps numeric --token-limit without consuming it", () => {
  expect(cleanArgs(["--token-limit", "4096"])).toEqual(["--token-limit", "4096"]);
});
it("keeps --session default without consuming it", () => {
  expect(cleanArgs(["--session", "default"])).toEqual(["--session", "default"]);
});
it.each([["--token-limit", "opaque-review-secret"], ["--session", "opaque-review-secret"]])("does not exempt secret values of %s", (flag, value) => {
  expect(cleanArgs([flag, value])).toEqual([flag, ""]);
});

it("redacts a --user password containing equals", () => {
  expect(cleanArgs(["--user", "user:opaque-review-secret=="], "curl")).toEqual(["--user", "user:"]);
});
it("redacts numeric curl credentials while retaining Docker UID:GID", () => {
  expect(cleanArgs(["--user", "1000:1000"], "curl")).toEqual(["--user", "1000:"]);
});
it("keeps redacting a combined curl proxy credential", () => {
  expect(cleanArgs(["-Uuser:opaque-review-secret"], "curl")).toEqual(["-Uuser:"]);
});
it("masks a known credential even in the retained short-user prefix", () => {
  const raw = { ...mcp({ kind: "stdio", command: "curl", args: ["-uReviewKnownUser314159:password"] }),
    ...provider({ apiKey: "ReviewKnownUser314159" }) };
  expect(JSON.stringify(buildShareableConfig(raw).config)).not.toContain("ReviewKnownUser314159");
});

it.each([
  ["compact -H", ["-HAuthorization: Bearer opaque-review-secret"]],
  ["header equals", ["--header=Authorization: Bearer opaque-review-secret"]],
  ["Azure subscription header", ["-H", "Ocp-Apim-Subscription-Key: opaque-review-secret"]],
] as const)("keeps redacting %s", (_name, args) => {
  expect(JSON.stringify(cleanArgs([...args], "curl"))).not.toContain("opaque-review-secret");
});


it.each([
  ["docker exec combined", "docker", ["exec", "-i", "db", "mysql", "-uroot", "-pSECRETPW"]],
  ["docker exec separate", "docker", ["exec", "db", "mysql", "-p", "SECRETPW"]],
  ["env wrapper", "env", ["mysql", "-pSECRETPW"]],
  ["npx mysql-mcp", "npx", ["-y", "mysql-mcp", "-pSECRETPW"]],
  ["mysqlsh", "mysqlsh", ["-pSECRETPW"]],
  ["sshpass combined", "sshpass", ["-pSECRETPW", "ssh", "host"]],
  ["sshpass separate", "sshpass", ["-p", "SECRETPW", "ssh", "host"]],
  ["mongosh separate", "mongosh", ["-u", "root", "-p", "SECRETPW"]],
  ["single-dash pass", "any-command", ["-pass=SECRETPW"]],
] as const)("third review redacts %s", (_name, command, args) => {
  expect(JSON.stringify(cleanArgs([...args], command))).not.toContain("SECRETPW");
});
it("third review detects the original command before a spaced POSIX path is omitted", () => {
  const result = getServer(mcp({ kind: "stdio", command: "/opt/my apps/mysql", args: ["-pX"] }));
  expect(result.transport.command).toBe("");
  expect(result.transport.args).toEqual(["-p"]);
});
it.each(["mysqlsh", "mysqlimport", "mysqlcheck", "mysqlshow", "mysqlpump", "mariadb-import", "mariadb-check",
  "mariadb-show", "mariadb-dump", "mariadb-admin", "mariadb-custom", "mongo", "mongosh", "mongodump", "mongorestore", "sshpass"])("third review covers password family %s", command => {
  expect(cleanArgs(["-pSECRETPW"], command)).toEqual(["-p"]);
});
it.each([
  ["uvx", ["mysql-mcp", "-pSECRETPW"]],
  ["npx", ["-y", "mysql-mcp@1.2.3", "-pSECRETPW"]],
  ["uvx", ["mysql-mcp@1.2.3", "-p", "SECRETPW"]],
] as const)("third review covers %s package wrapper %j", (command, args) => {
  expect(JSON.stringify(cleanArgs([...args], command))).not.toContain("SECRETPW");
});
it("third review redacts separate single-dash pass", () => {
  expect(cleanArgs(["-pass", "SECRETPW"])).toEqual(["-pass", ""]);
});
it("third review does not use a later command to redact an earlier Docker port", () => {
  expect(cleanArgs(["-p8080", "exec", "db", "mysql", "-pSECRETPW"], "docker")).toEqual(["-p8080", "exec", "db", "mysql", "-p"]);
});
it.each(["docker", "podman"])("third review preserves %s user and group names", command => {
  expect(cleanArgs(["run", "--user", "app:app"], command)).toEqual(["run", "--user", "app:app"]);
});
it.each([["--user", "OpaqueFixtureToken34159:"], ["--user=OpaqueFixtureToken34159:"], ["-uOpaqueFixtureToken34159:"]])("third review redacts a passwordless credential %s", (...args) => {
  expect(JSON.stringify(cleanArgs(args, "curl"))).not.toContain("OpaqueFixtureToken34159");
});
it.each(["X-Auth-Token", "PRIVATE-TOKEN"])("third review redacts the %s header", name => {
  expect(JSON.stringify(cleanArgs(["-H", name + ": SECRETPW"], "curl"))).not.toContain("SECRETPW");
});
it("third review still masks a known credential in a Docker user name", () => {
  const raw = { ...mcp({ kind: "stdio", command: "docker", args: ["run", "--user", "KnownDockerUser314159:app"] }),
    ...provider({ apiKey: "KnownDockerUser314159" }) };
  expect(JSON.stringify(buildShareableConfig(raw).config)).not.toContain("KnownDockerUser314159");
});

it("third review keeps a named password flag in the mysql family", () => {
  expect(cleanArgs(["-pass", "SECRETPW", "-pass=SECRETPW"], "mysql")).toEqual(["-pass", "", "-pass="]);
});
