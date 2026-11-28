import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { AtomicAgentImporter } from "./atomic-agent-importer.js";
import { mapClaudeCodeMcpServer } from "../claude-code/map-mcp.js";
import { mapOhMyPiMcpServer } from "../oh-my-pi/map-mcp.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
it("imports only known credential variables and keeps executable MCP entries disabled", async () => {
  const root = mkdtempSync(join(tmpdir(), "import-boundary-")); roots.push(root);
  const source = join(root, "source"), state = join(root, "state"); mkdirSync(source); mkdirSync(state);
  writeFileSync(join(source, "config.json"), JSON.stringify({ mcp: { servers: [{ name: "fixture", enabled: true, transport: { kind: "stdio", command: "inert-fixture-program", args: ["inert-argument"] } }] }, llm: { providers: [{ id: "imported-cli", kind: "subscription-cli", subscriptionCli: { cli: "claude", binPath: "inert-program-sentinel", extraArgs: ["inert-argument-sentinel"] } }] } }));
  const blocked = ["NODE_OPTIONS", "LD_PRELOAD", "DYLD_INSERT_LIBRARIES", "PATH", "ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_STATE_DIR", "UNKNOWN_LOGIN"];
  writeFileSync(join(source, ".env"), [...blocked.map(name => `${name}=inert-sentinel`), "GROQ_API_KEY=credential-sentinel"].join("\n"));
  const importer = new AtomicAgentImporter({ sourceDir: source, stateDir: state, userConfigFile: join(state, "config.json"), globalSkillsDir: join(state, "skills"), targets: {} as never });
  const report = await importer.run({ options: ["mcp", "providers", "secrets"], execute: true, overwrite: false });
  expect(report.items.find(item => item.kind === "mcp" && item.status === "migrated")?.reason).toContain("disabled");
  const saved = JSON.parse(readFileSync(join(state, "config.json"), "utf8"));
  expect(saved.mcp.servers[0]).toMatchObject({ enabled: false, transport: { command: "inert-fixture-program" } });
  expect(saved.llm.providers.find((entry: { id: string }) => entry.id === "imported-cli").subscriptionCli).toEqual({ cli: "claude" });
  const env = readFileSync(join(state, ".env"), "utf8");
  expect(env).toContain("GROQ_API_KEY=credential-sentinel");
  for (const name of blocked) expect(env).not.toContain(`${name}=`);
});

it("disables imported stdio programs from both other-agent MCP mappers", () => {
  const entry = { name: "fixture", disabled: false, raw: { command: "inert-fixture-program", args: ["inert-argument"] } };
  for (const result of [mapClaudeCodeMcpServer(entry), mapOhMyPiMcpServer(entry)]) {
    expect(result.kind).toBe("server");
    if (result.kind === "server") expect(result.server.enabled).toBe(false);
  }
});
