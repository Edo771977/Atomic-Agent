import { expect, it } from "vitest";
import { buildApiKeyCommandEnv } from "./api-key-command-env.js";
import { cliChildEnv } from "../subscription-cli/cli-child-env.js";

it.each([
  "http://user:synthetic-password@proxy.example:8080",
  "postgres://user:synthetic-password@db.example/app",
  "https://user%40tenant:synthetic%2Dpassword@proxy.example",
  "http://user@proxy.example",
])("excludes URL credentials from both helper environments: %s", value => {
  for (const env of [buildApiKeyCommandEnv({ PATH: "fixture", HTTPS_PROXY: value, DATABASE_URL: value }), cliChildEnv(undefined, { PATH: "fixture", HTTPS_PROXY: value, DATABASE_URL: value })]) {
    expect(env.HTTPS_PROXY).toBeUndefined(); expect(env.DATABASE_URL).toBeUndefined();
    expect(JSON.stringify(env)).not.toContain("synthetic"); expect(env.PATH).toBe("fixture");
  }
});

it("retains URLs without userinfo", () => {
  expect(buildApiKeyCommandEnv({ HTTPS_PROXY: "http://proxy.example:8080" }).HTTPS_PROXY).toBe("http://proxy.example:8080");
});
