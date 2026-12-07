import { describe, expect, it, vi } from "vitest";
import { McpClient } from "./mcp-client.js";

function discovery(tools: unknown[], config: Record<string, unknown> = {}) {
  const client = new McpClient({ name: "demo", enabled: true, transport: { kind: "stdio", command: "unused" }, ...config });
  const sdk = { getServerCapabilities: () => ({ tools: {} }), listTools: async () => ({ tools }), readResource: vi.fn(), callTool: vi.fn() };
  (client as unknown as { client: unknown }).client = sdk;
  return { client, sdk };
}
describe("MCP app-only visibility before catalog registration", () => {
  it("keeps default/model-visible tools and drops app-only or empty visibility", async () => {
    const { client, sdk } = discovery([
      { name: "ordinary" },
      { name: "both", _meta: { ui: { visibility: ["model", "app"], resourceUri: "ui://page" } } },
      { name: "model", _meta: { ui: { visibility: ["model"] } } },
      { name: "host_only", _meta: { ui: { visibility: ["app"] } } },
      { name: "nobody", _meta: { ui: { visibility: [] } } },
    ]);
    expect((await client.refreshCatalog()).tools.map(t => t.rawName)).toEqual(["ordinary", "both", "model"]);
    expect(sdk.readResource).not.toHaveBeenCalled(); expect(sdk.callTool).not.toHaveBeenCalled();
  });
  it.each([null, "model", ["model", "unknown"], ["model", "app", "model"], Array(10000).fill("model")])("fails closed on malformed or oversized explicit visibility", async visibility => {
    const { client } = discovery([{ name: "restricted", _meta: { ui: { visibility } } }]);
    expect((await client.refreshCatalog()).tools).toEqual([]);
  });
  it("cannot override the operator tool allow/deny lists or alter resource classification", async () => {
    const { client } = discovery([
      { name: "disabled", _meta: { ui: { visibility: ["model"] } } },
      { name: "hidden", _meta: { ui: { visibility: ["app"] } } },
      { name: "visible", _meta: { ui: { visibility: ["model"] } } },
    ], { enabledTools: ["disabled", "hidden", "visible"], disabledTools: ["disabled"] });
    const catalog = await client.refreshCatalog();
    expect(catalog.tools.map(t => t.qualifiedName)).toEqual(["mcp.demo.visible"]);
    expect(catalog.tools[0]?.resourceClass).toBe("unknown");
    expect(catalog.tools[0]).not.toHaveProperty("ui");
  });
});


it("logs malformed visibility without metadata or valid app-only tools", async () => {
 const logger={warn:vi.fn()};
 const client=new McpClient({name:"demo",enabled:true,transport:{kind:"stdio",command:"unused"}},{logger});
 const tools=[{name:"broken",description:"private-description",_meta:{ui:{visibility:["private-sentinel"],resourceUri:"ui://private-page"}}},{name:"app_only",_meta:{ui:{visibility:["app"]}}},{name:"ordinary"}];
 (client as unknown as {client:unknown}).client={getServerCapabilities:()=>({tools:{}}),listTools:async()=>({tools})};
 expect((await client.refreshCatalog()).tools.map(t=>t.rawName)).toEqual(["ordinary"]);
 expect(logger.warn).toHaveBeenCalledExactlyOnceWith("mcp.tool_hidden",{tool:"broken",reason:"malformed visibility metadata"});
 expect(JSON.stringify(logger.warn.mock.calls)).not.toMatch(/private|resourceUri|description/);
});
