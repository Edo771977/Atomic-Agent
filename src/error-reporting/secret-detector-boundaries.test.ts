import { expect, it, vi } from "vitest";
import { knownSecretsFromEnv, maskSecretsDeep } from "./secret-detector.js";

const key = "opaqueServeKeySentinel_9283";
const known = [{ label: "serve-api-key", value: key, exact: true }];
it("masks object property names without mutating their source", () => {
  const input = { [key]: { harmless: true }, ordinary: key };
  const result = maskSecretsDeep(input, known);
  expect(JSON.stringify(result)).not.toContain(key);
  expect(input[key]).toEqual({ harmless: true });
});
it("replaces an over-depth container instead of returning its secret subtree", () => {
  let value: unknown = { text: key };
  for (let i = 0; i < 40; i++) value = { child: value };
  const result = JSON.stringify(maskSecretsDeep(value, known));
  expect(result).not.toContain(key);
  expect(result).toContain("redacted:depth-limit");
});

it("preserves over-depth structured content when there are no known secrets", () => {
  let value: unknown = { text: "harmless deeply nested MCP content" };
  for (let i = 0; i < 40; i++) value = { child: value };
  expect(maskSecretsDeep(value, [])).toBe(value);
  expect(JSON.stringify(maskSecretsDeep(value, []))).toContain("harmless deeply nested MCP content");
});

function nested(value:unknown, depth=40):unknown {for(let i=0;i<depth;i++)value={child:value};return value;}
it("preserves a harmless 40-level subtree with an unrelated GITHUB_TOKEN",()=>{
 vi.stubEnv("GITHUB_TOKEN","OpaqueGithubToken_14aBcD");try{const input=nested({text:"ordinary MCP structured content"});expect(maskSecretsDeep(input,knownSecretsFromEnv())).toBe(input);}finally{vi.unstubAllEnvs();}
});
it("does not withhold a deep subtree for short unusable inferred secrets",()=>{
 const input=nested({text:"ordinary structured content"});expect(maskSecretsDeep(input,[{label:"short",value:"abc"}])).toBe(input);
});
it("masks an actually present usable known value at level 35",()=>{
 const value="OpaqueGithubToken_14aBcD",input=nested({text:value},35);
 expect(JSON.stringify(maskSecretsDeep(input,[{label:"GITHUB_TOKEN",value}]))).not.toContain(value);
});
it("keeps an unrelated deep branch while masking a known value elsewhere",()=>{
 const value="OpaqueGithubToken_14aBcD",deep=nested({text:"MCP payload is intact"});
 const out=maskSecretsDeep({shallow:value,deep},[{label:"GITHUB_TOKEN",value}]);
 expect(out.shallow).not.toContain(value);expect(out.deep).toBe(deep);
});
it("finds a deep known value in escaped property names without relying on JSON spelling",()=>{
 const value='Opaque"Owner\\name_1789',input=nested({[value]:"record"},35);
 expect(JSON.stringify(maskSecretsDeep(input,[{label:"serve-api-key",value,exact:true}]))).toContain("redacted:depth-limit");
});
