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
    expect(JSON.stringify(report)).not.toContain("example.invalid");
    expect(JSON.parse(readFileSync(join(source, "config.json"), "utf8")).mcp.servers[0]).toEqual(entry);
  });
});
