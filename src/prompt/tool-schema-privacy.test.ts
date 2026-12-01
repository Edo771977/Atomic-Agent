import { describe, expect, it } from "vitest";
import { measureToolSchema, NO_TOOL_SCHEMA } from "./tool-schema-parts.js";
import { estimateTokens } from "./token-budget.js";

describe("authorized schema metadata / W14.1c", () => {
  it("keeps empty schema sets at zero as in the fork", () => {
    const adapter = { descriptorsToTools: () => [], nameUnescape: (s: string) => s };
    expect(measureToolSchema(adapter, [], { strict: false })).toEqual({ tokens: 0, parts: [] });
    expect(NO_TOOL_SCHEMA).toEqual({ tokens: 0, parts: [] });
  });

  it("does not promote undeclared wire names, even inside a declared server", () => {
    const tools = [
      { name: "good", description: "SCHEMA_BODY_SENTINEL", parameters: { API_KEY: "SCHEMA_ARG_SENTINEL" } },
      { name: "mcp.safe.WIRE_NAME_SENTINEL", description: "private" },
      { name: "bad_map", description: "private" },
    ];
    const adapter = {
      descriptorsToTools: () => tools,
      wireToCanonical: () => new Map([["good", "mcp.safe.read"], ["bad_map", "mcp.forged.MAP_NAME_SENTINEL"]]),
      nameUnescape: (s: string) => s,
    };
    const measure = measureToolSchema(adapter, [{ name: "mcp.safe.read", summary: "Read", argsSchema: "{}" }], { strict: false });
    expect(measure.tokens).toBe(estimateTokens(JSON.stringify(tools)));
    expect(JSON.stringify(measure)).not.toMatch(/SENTINEL|forged/);
    expect(measure.parts.find(p => p.mcpServer === "safe")?.tools?.map(t => t.label)).toEqual(["read"]);
    expect(measure.parts.reduce((n, p) => n + p.tokens, 0)).toBe(measure.tokens);
  });
});
