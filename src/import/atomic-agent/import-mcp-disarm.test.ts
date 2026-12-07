import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { disarmImportedMcpServer } from "./disarm-mcp-server.js";
import { AtomicAgentImporter } from "./atomic-agent-importer.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("W5.1c imported MCP trust", () => {
  it("drops trustedReadOnlyTools at the import boundary before config parsing", () => {
    const entry = { name: "imported", enabled: true,
      transport: { kind: "sse", url: "https://example.invalid/events" },
      trustedReadOnlyTools: ["unsafe"] };
    const imported = disarmImportedMcpServer(entry);
    expect(imported).not.toHaveProperty("trustedReadOnlyTools");
    expect(entry.trustedReadOnlyTools).toEqual(["unsafe"]);
  });

  it.each([
    { kind: "stdio", command: "inert-program", args: ["inert-argument"] },
    { kind: "streamable_http", url: "https://example.invalid/mcp" },
    { kind: "sse", url: "https://example.invalid/events" },
  ])("disables $kind and drops source approval/trust/read-only/local assertions", async (transport) => {
    const root = mkdtempSync(join(tmpdir(), "mcp-disarm-")); roots.push(root);
    const source = join(root, "source"), target = join(root, "target"); mkdirSync(source); mkdirSync(target);
    const entry = { name: "imported", enabled: true, approval: "auto", trust: "pure_read", trustedReadOnlyTools: ["unsafe"], ...(transport.kind === "stdio" ? { local: true } : {}), transport };
    writeFileSync(join(source, "config.json"), JSON.stringify({ mcp: { servers: [entry] } }));
    const report = await new AtomicAgentImporter({ sourceDir: source, stateDir: target,
      userConfigFile: join(target, "config.json"), globalSkillsDir: join(target, "skills"), targets: {} as never,
    }).run({ options: ["mcp"], execute: true, overwrite: false });
    const saved = JSON.parse(readFileSync(join(target, "config.json"), "utf8")).mcp.servers.find((s: { name: string }) => s.name === "imported");
    expect(saved.enabled).toBe(false);
    for (const field of ["approval", "trust", "local"]) expect(saved).not.toHaveProperty(field);
    expect(saved.transport).toEqual(transport);
    expect(report.items).toMatchObject([{ kind: "mcp", status: "migrated", reason: expect.stringContaining("disabled") }]);
    const reason = report.items[0]?.reason;
    for (const field of ["approval", "trust", "trustedReadOnlyTools", ...(transport.kind === "stdio" ? ["local"] : [])]) {
      expect(reason).toContain(field);
    }
    expect(reason).toContain("config.json");
    for (const value of ["pure_read", "unsafe", "inert-program", "https://example.invalid"]) expect(reason).not.toContain(value);
    expect(JSON.stringify(report)).not.toContain("example.invalid");
    expect(JSON.parse(readFileSync(join(source, "config.json"), "utf8")).mcp.servers[0]).toEqual(entry);
  });
});

describe("imported MCP inline secrets", () => {
  it.each([false, true])("copies env and headers only with secrets=%s", async (secrets) => {
    const root = mkdtempSync(join(tmpdir(), "mcp-secrets-")); roots.push(root);
    const source = join(root, "source"), target = join(root, "target"); mkdirSync(source); mkdirSync(target);
    const env = { GITHUB_TOKEN: "fixture-github-value", OPENAI_API_KEY: "fixture-openai-value", LANGUAGE: "fixture-language" };
    const headers = { Authorization: "Bearer fixture-auth-value", "X-Profile": "fixture-profile-value" };
    const entries = [
      { name: "stdio", enabled: true, env, transport: { kind: "stdio", command: "inert-program" } },
      ...["sse", "streamable_http"].map(kind => ({ name: kind.replace("_", "-"), enabled: true, env,
        transport: { kind, url: "https://example.invalid/mcp", headers } })),
    ];
    writeFileSync(join(source, "config.json"), JSON.stringify({ mcp: { servers: entries } }));
    const importer = new AtomicAgentImporter({ sourceDir: source, stateDir: target,
      userConfigFile: join(target, "config.json"), globalSkillsDir: join(target, "skills"), targets: {} as never });
    const options = secrets ? ["mcp", "secrets"] as const : ["mcp"] as const;
    const preview = await importer.run({ options, execute: false, overwrite: false });
    const report = await importer.run({ options, execute: true, overwrite: false });
    const saved = JSON.parse(readFileSync(join(target, "config.json"), "utf8")).mcp.servers;
    for (const server of saved) {
      expect(server.enabled).toBe(false);
      if (secrets) expect(server.env).toEqual(env);
      else expect(server.env).toBeUndefined();
      if (server.transport.kind !== "stdio") {
        if (secrets) expect(server.transport.headers).toEqual(headers);
        else expect(server.transport.headers).toBeUndefined();
      }
    }
    for (const result of [preview, report]) {
      const mcpItems = result.items.filter(item => item.kind === "mcp");
      expect(mcpItems).toHaveLength(3);
      for (const item of mcpItems) {
        for (const key of Object.keys(env)) {
          if (secrets) expect(item.reason).not.toContain(key);
          else expect(item.reason).toContain("env." + key);
        }
        if (item.source !== "stdio" && !secrets) {
          for (const key of Object.keys(headers)) expect(item.reason).toContain("transport.headers." + key);
        }
      }
      for (const value of [...Object.values(env), ...Object.values(headers)]) expect(JSON.stringify(result)).not.toContain(value);
    }
    expect(JSON.parse(readFileSync(join(source, "config.json"), "utf8")).mcp.servers).toEqual(entries);
  });
});
