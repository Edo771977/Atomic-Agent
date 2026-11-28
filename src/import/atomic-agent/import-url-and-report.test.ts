import { expect, it } from "vitest";
import { stripUnknownKeySources } from "../../setup-share/known-provider-env.js";

it("applies credential destination filtering to url as well as baseUrl", () => {
  const entry: Record<string, unknown> = { id: "fixture", kind: "openai-compatible", url: "https://user:synthetic-password@foreign.example", apiKeyEnvVar: "OPENAI_API_KEY" };
  expect(stripUnknownKeySources(entry)).toContain("url");
  expect(entry).not.toHaveProperty("url");
});
