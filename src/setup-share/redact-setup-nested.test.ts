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
