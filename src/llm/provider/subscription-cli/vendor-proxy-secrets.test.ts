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
for (const name of ["HTTPS_PROXY", "ALL_PROXY", "HTTP_PROXY"] as const) for (const scheme of ["", "http://"]) it.each([
  "aws-secret-sentinel:independent@proxy.invalid:8080",
  "user:aws%2Dsecret%2Dsentinel@proxy.invalid:8080",
  "user:independent@proxy.invalid:8080/?token=aws%2Dsecret%2Dsentinel",
  "proxy.invalid:8080/?token=configured%2Dsecret%2Dsentinel",
  "proxy.invalid:8080/prefix-aws%2Dsecret%2Dsentinel-suffix",
])(`rejects blocked ${name} content with scheme ${scheme}: %s`, suffix => {
  expect(cliChildEnv([], { [name]: scheme + suffix, AWS_SECRET_ACCESS_KEY: "aws-secret-sentinel" }, "claude")[name]).toBeUndefined();
});
it.each(["HTTPS_PROXY", "ALL_PROXY", "HTTP_PROXY"])("retains independent schemeless %s authentication", name => {
  const value = "user:independent@proxy.invalid:8080/?route=vendor";
  expect(cliChildEnv([], { [name]: value, AWS_SECRET_ACCESS_KEY: "aws-secret-sentinel" }, "claude")[name]).toBe(value);
});
it.each(["localhost,http://host.invalid/?token=aws%2Dsecret%2Dsentinel", "localhost,http://host.invalid/private-aws-secret-sentinel"])("does not retain blocked NO_PROXY path/query content after removing userinfo: %s", NO_PROXY => {
  expect(cliChildEnv([], { NO_PROXY, AWS_SECRET_ACCESS_KEY: "aws-secret-sentinel" }, "claude").NO_PROXY).toBeUndefined();
});
it.each(["HTTPS_PROXY", "ALL_PROXY", "HTTP_PROXY"])("retains the combined decoded userinfo check for %s", name => {
  const value = "http://aws:secret%3Asentinel@proxy.invalid:8080";
  expect(cliChildEnv([], { [name]: value, AWS_SECRET_ACCESS_KEY: "aws:secret:sentinel" }, "claude")[name]).toBeUndefined();
});
for (const name of ["HTTPS_PROXY", "ALL_PROXY", "HTTP_PROXY"] as const) for (const scheme of ["", "http://"]) it.each([
  "host-secret-sentinel.proxy.invalid:8080", "user:independent@host%2Dsecret%2Dsentinel.proxy.invalid:8080", "HOST-SECRET-SENTINEL.proxy.invalid:8080",
])(`rejects an excluded secret in ${name} hostname with scheme ${scheme}: %s`, host => {
  expect(cliChildEnv([], { [name]: scheme + host, AWS_SECRET_ACCESS_KEY: "host-secret-sentinel" }, "claude")[name]).toBeUndefined();
});
for (const name of ["HTTPS_PROXY", "ALL_PROXY", "HTTP_PROXY"]) for (const scheme of ["", "http://"]) it.each([
  ["user:aws%252Dsecret%252Dsentinel@proxy.invalid:8080", "aws-secret-sentinel"],
  ["aws%252Dsecret%252Dsentinel:independent@proxy.invalid:8080", "aws-secret-sentinel"],
  ["configured%252Dsecret%252Dsentinel:independent@proxy.invalid:8080", "aws-secret-sentinel"],
  ["aws:secret%253Asentinel@proxy.invalid:8080", "aws:secret:sentinel"],
])(`rejects a double-encoded blocked secret in ${name} with scheme ${scheme}: %s`, (suffix, secret) => {
  expect(cliChildEnv([], { [name]: scheme + suffix, AWS_SECRET_ACCESS_KEY: secret }, "claude")[name]).toBeUndefined();
});
it.each(["independent%25percent", "independent%2525percent", "independent%25deadbeef", "independent%25abc"])("retains independent percent-containing proxy authentication: %s", password => {
  const HTTPS_PROXY = `http://user:${password}@proxy.invalid:8080`;
  expect(cliChildEnv([], { HTTPS_PROXY }, "claude").HTTPS_PROXY).toBe(HTTPS_PROXY);
});
for (const name of ["HTTPS_PROXY", "ALL_PROXY", "HTTP_PROXY"]) for (const scheme of ["", "http://"]) for (const passes of [3, 4, 5]) it.each(["username", "password", "combined"])(`blocks ${passes}-encoded synthetic userinfo in ${name} with scheme ${scheme}: %s`, field => {
  const secret = field === "combined" ? "synthetic:proxy:sentinel" : "synthetic/proxy-sentinel";
  let encoded = field === "combined" ? "proxy:sentinel" : secret;
  for (let pass = 0; pass < passes; pass++) encoded = encodeURIComponent(encoded);
  const userinfo = field === "username" ? `${encoded}:independent` : field === "password" ? `user:${encoded}` : `synthetic:${encoded}`;
  expect(cliChildEnv([], { [name]: `${scheme}${userinfo}@proxy.invalid:8080`, AWS_SECRET_ACCESS_KEY: secret }, "claude")[name]).toBeUndefined();
});
for (const name of ["HTTPS_PROXY", "ALL_PROXY", "HTTP_PROXY"]) for (const scheme of ["", "http://"]) for (const passes of [6, 7]) it.each(["username", "password", "combined"])(`rejects residual encoding after the five-pass bound in ${name}, ${passes} encodings: %s`, field => {
  const secret = field === "combined" ? "synthetic:proxy:sentinel" : "synthetic/proxy-sentinel";
  let encoded = field === "combined" ? "proxy:sentinel" : secret;
  for (let pass = 0; pass < passes; pass++) encoded = encodeURIComponent(encoded);
  const userinfo = field === "username" ? `${encoded}:independent` : field === "password" ? `user:${encoded}` : `synthetic:${encoded}`;
  expect(cliChildEnv([], { [name]: `${scheme}${userinfo}@proxy.invalid:8080`, AWS_SECRET_ACCESS_KEY: secret }, "claude")[name]).toBeUndefined();
});
