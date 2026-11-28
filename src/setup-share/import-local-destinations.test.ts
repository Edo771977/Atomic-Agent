import { expect, it } from "vitest";
import { stripUnknownKeySources } from "./known-provider-env.js";

it.each([
  ["llama-server", "url", "http://127.0.0.1:8080"], ["llama-server", "url", "http://[::1]:8080"],
  ["openai-compatible", "baseUrl", "http://localhost:8080/v1"], ["openai-compatible", "baseUrl", "http://127.0.0.1:8080/v1"],
])("retains a literal local destination for %s/%s", (kind, field, address) => {
  const entry: Record<string, unknown> = { kind, [field]: address, apiKeyEnvVar: "UNREVIEWED_LOCAL_KEY" };
  expect(stripUnknownKeySources(entry)).not.toContain(field);
  expect(entry[field]).toBe(address);
  expect(entry.apiKeyEnvVar).toBeUndefined();
});
it.each(["http://user:sentinel@127.0.0.1:8080", "http://localhost.evil.test:8080", "http://localhost.:8080", "http://127.0.0.1.nip.io:8080"])("withholds unsafe local lookalikes and userinfo: %s", url => {
  for (const [kind, field] of [["llama-server", "url"], ["openai-compatible", "baseUrl"]]) {
    const entry: Record<string, unknown> = { kind, [field!]: url };
    expect(stripUnknownKeySources(entry)).toContain(field);
  }
});
