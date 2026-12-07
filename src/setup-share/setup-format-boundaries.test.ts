import { describe, expect, it } from "vitest";
import { buildShareableConfig } from "./redact-setup-config.js";
import { BUNDLE_FORMAT, BUNDLE_VERSION, manifestProblem } from "./setup-bundle-format.js";
const provider = (extra: Record<string, unknown>) => ({ llm: { providers: [{ id: "p", kind: "openai-compatible", baseUrl: "https://api.openai.com/v1", ...extra }] } });
const manifest = () => ({ format: BUNDLE_FORMAT, version: BUNDLE_VERSION, createdAt: "2026-12-07T00:00:00Z", appVersion: null, contents: { skills: [], agents: [], mcpServers: [], providers: [], personas: [], memory: false }, redacted: [], leftOut: [], files: [] });
describe("setup format first-wave boundaries", () => {
  it("removes a known opaque credential from arbitrary nested text without mutating input", () => {
    const raw = provider({ apiKey: "opaque-credential-123", note: "use opaque-credential-123", apiKeyCommand: ["dangerous-helper"] });
    const before = JSON.stringify(raw); const shared = buildShareableConfig(raw);
    expect(JSON.stringify(shared)).not.toContain("opaque-credential-123");
    expect(JSON.stringify(shared)).not.toContain("dangerous-helper");
    expect(JSON.stringify(raw)).toBe(before);
  });
  it("does not leak credential-shaped provider ids or object keys into diagnostics", () => {
    expect(() => buildShareableConfig(provider({ id: "sk-123456789012345678901234567890" }))).toThrow();
  });
  it("does not carry imported MCP authority", () => {
    const result = buildShareableConfig({ mcp: { servers: [{ name: "p", enabled: true, trust: "trusted", approval: "never", trustedReadOnlyTools: ["*"], localOnlyEgress: true, transport: { kind: "sse", url: "https://example.test?data=private#secret" } }] } });
    const entry = (result.config.mcp as { servers: Record<string, unknown>[] }).servers[0]!;
    expect(entry.enabled).toBe(false);
    for (const key of ["trust", "approval", "trustedReadOnlyTools", "localOnlyEgress"]) expect(entry).not.toHaveProperty(key);
    expect(JSON.stringify(result)).not.toContain("data=private"); expect(JSON.stringify(result)).not.toContain("#secret");
  });
  it("refuses oversized, deeply nested, cyclic, accessor and prototype input", () => {
    expect(() => buildShareableConfig(provider({ note: "x".repeat(300_000) }))).toThrow();
    let deep: Record<string, unknown> = {}; for (let i=0;i<20;i++) deep = { child: deep };
    expect(() => buildShareableConfig(provider({ deep }))).toThrow();
    const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic; expect(() => buildShareableConfig(cyclic)).toThrow();
    let read = false; const accessor = Object.defineProperty({}, "llm", { enumerable: true, get() { read = true; return {}; } });
    expect(() => buildShareableConfig(accessor)).toThrow(); expect(read).toBe(false);
    expect(() => buildShareableConfig(JSON.parse('{"__proto__":{"polluted":true}}'))).toThrow();
  });
  it.each([0, -1, 0.5, NaN, Infinity, "1"])("requires exactly a supported manifest version: %s", version => {
    expect(manifestProblem({ ...manifest(), version })).not.toBeNull();
  });
  it("refuses invalid sizes, duplicate/case-alias paths and entry caps", () => {
    for (const size of [-1, NaN, Infinity, 1.5, 9*1024*1024]) expect(manifestProblem({ ...manifest(), files: [{ path: "config.json", size }] })).not.toBeNull();
    expect(manifestProblem({ ...manifest(), files: [{ path: "skills/a/file.txt", size: 1 }, { path: "skills/a/FILE.txt", size: 1 }] })).not.toBeNull();
    expect(manifestProblem({ ...manifest(), files: Array.from({ length: 5001 }, (_, n) => ({ path: `skills/a/${n}.txt`, size: 0 })) })).not.toBeNull();
  });
  it("accepts bounded valid metadata and refuses traversal and OS-special names", () => {
    expect(manifestProblem({ ...manifest(), contents: {...manifest().contents, skills: ["demo"]}, files: [{ path: "skills/demo/SKILL.md", size: 100 }] })).toBeNull();
    for (const path of ["../config.json", "skills/a/CON", "skills/a/name.", "skills/a/name ", "skills/a/file:stream", "skills/a/../outside"]) expect(manifestProblem({ ...manifest(), files: [{ path, size: 1 }] })).not.toBeNull();
  });
});


describe("strict manifest contents", () => {
 it.each(["../escape","bad/name","CON","trailing."])("rejects unsafe skill/agent names %s", name => {
  expect(manifestProblem({...manifest(),contents:{...manifest().contents,skills:[name]}})).not.toBeNull();
  expect(manifestProblem({...manifest(),contents:{...manifest().contents,agents:[name]}})).not.toBeNull();
 });
 it("requires exact skills agents memory and config file inventories", () => {
  const c=manifest().contents;
  for(const raw of [
   {...manifest(),contents:{...c,skills:["demo"]}},
   {...manifest(),files:[{path:"skills/demo/SKILL.md",size:1}]},
   {...manifest(),contents:{...c,agents:["worker"]}},
   {...manifest(),files:[{path:"agents/worker.md",size:1}]},
   {...manifest(),contents:{...c,memory:true}},
   {...manifest(),files:[{path:"memory.sqlite",size:1}]},
   {...manifest(),contents:{...c,providers:["p"]}},
  ]) expect(manifestProblem(raw)).not.toBeNull();
  expect(manifestProblem({...manifest(),contents:{...c,skills:["demo"],agents:["worker"],providers:["p"],memory:true},files:[{path:"skills/demo/SKILL.md",size:1},{path:"agents/worker.md",size:1},{path:"config.json",size:1},{path:"memory.sqlite",size:1}]})).toBeNull();
 });
 it.each(["December 7 2026","2026-02-30T00:00:00Z","2026-12-07","2026-12-07T25:00:00Z"])("rejects non-strict ISO time %s", createdAt => {
  expect(manifestProblem({...manifest(),createdAt})).not.toBeNull();
 });
 it("rejects unknown keys at every manifest schema object", () => {
  expect(manifestProblem({...manifest(),unknown:true})).not.toBeNull();
  expect(manifestProblem({...manifest(),contents:{...manifest().contents,unknown:true}})).not.toBeNull();
  expect(manifestProblem({...manifest(),files:[{path:"config.json",size:1,unknown:true}]})).not.toBeNull();
 });
});
