import { expect, it, vi } from "vitest";
import { cliChildEnv } from "./cli-child-env.js";

vi.mock("../../../config/index.js", () => ({ getConfig: () => ({ llm: { providers: [{ apiKey: "configured-secret-sentinel" }] } }) }));
for (const name of ["HTTPS_PROXY", "http_proxy", "ALL_PROXY"] as const) it.each([
  "http://proxy-user:aws-secret-sentinel@proxy.invalid:8080",
  "http://aws-secret-sentinel:proxy-password@proxy.invalid:8080",
  "http://proxy-user:aws%2Dsecret%2Dsentinel@proxy.invalid:8080",
  "http://configured%2Dsecret%2Dsentinel:proxy-password@proxy.invalid:8080",
  "http://proxy-user:prefix-aws%2Dsecret%2Dsentinel-suffix@proxy.invalid:8080",
])(`does not tunnel an excluded secret through ${name} userinfo: %s`, value => {
  const env = cliChildEnv([], { [name]: value, AWS_SECRET_ACCESS_KEY: "aws-secret-sentinel", PATH: "synthetic-path" }, "claude");
  expect(env[name]).toBeUndefined(); expect(env.PATH).toBe("synthetic-path");
});
it.each(["NO_PROXY", "no_proxy"])("removes userinfo from %s without losing the destination list", name => {
  const env = cliChildEnv([], { [name]: "localhost,http://user:synthetic-password@proxy.invalid:8080,user:synthetic-password@.internal,[::1]" }, "claude");
  expect(env[name]).toBe("localhost,http://proxy.invalid:8080,.internal,[::1]");
  expect(env[name]).not.toContain("synthetic-password"); expect(env[name]).not.toContain("@");
});
it("keeps independent proxy credentials and exclusions intact", () => {
  const proxy = "http://proxy-user:independent-proxy-password@proxy.invalid:8080";
  expect(cliChildEnv([], { HTTPS_PROXY: proxy, AWS_SECRET_ACCESS_KEY: "aws-secret-sentinel" }, "claude").HTTPS_PROXY).toBe(proxy);
  expect(cliChildEnv(["HTTPS_PROXY"], { HTTPS_PROXY: proxy }, "claude").HTTPS_PROXY).toBeUndefined();
});
