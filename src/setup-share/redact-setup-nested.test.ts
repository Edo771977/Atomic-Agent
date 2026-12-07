import { describe, expect, it } from "vitest";
import { buildShareableConfig } from "./redact-setup-config.js";
describe("setup recursive credential forms", () => {
  it("blanks nested/uppercase credentials and secret operands beginning with minus", () => {
    const result = buildShareableConfig({ mcp: { servers: [{ name: "a", API_KEY: { nested: "opaque-nested-secret" }, transport: { kind: "stdio", command: "example", args: ["--password", "-opaque-arg-secret"] } }] } });
    const text = JSON.stringify(result);
    expect(text).not.toContain("opaque-nested-secret"); expect(text).not.toContain("opaque-arg-secret");
  });
  it("rejects object argv rather than copying unexamined data", () => {
    expect(() => buildShareableConfig({ mcp: { servers: [{ name: "a", transport: { kind: "stdio", command: "example", args: [{ secret: "opaque" }] } }] } })).toThrow();
  });
});


it("keeps only remote origins and detects Telegram tokens in free text", () => {
 const urls=["https://mcp.zapier.com/api/mcp/s/opaque-zapier/mcp","https://mcp.composio.dev/opaque-composio","https://hooks.slack.com/services/T123/B123/opaque-slack"];
 const token="123456789:"+"a".repeat(35);
 const r=buildShareableConfig({mcp:{servers:urls.map((url,i)=>({name:"s"+i,transport:{kind:"sse",url}}))},llm:{providers:[{id:"local",kind:"llama-server",baseUrl:urls[2]}]},agent:{personas:{definitions:{p:{instructions:"bot credential "+token,style:"https://api.telegram.org/bot"+token+"/getMe"}}}}});
 const servers=(r.config.mcp as {servers:{transport:{url:string}}[]}).servers;
 expect(servers.map(s=>s.transport.url)).toEqual(urls.map(url=>new URL(url).origin));
 expect((r.config.llm as {providers:{baseUrl:string}[]}).providers[0]!.baseUrl).toBe("https://hooks.slack.com");
 expect(JSON.stringify(r)).not.toContain(token);
 for(const name of ["opaque-zapier","opaque-composio","opaque-slack"])expect(JSON.stringify(r)).not.toContain(name);
 expect(r.redacted).toContain("mcp.servers[s0].transport.url");
});
