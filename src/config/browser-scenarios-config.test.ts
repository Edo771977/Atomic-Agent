import { expect, it } from "vitest";
import { parseUserConfigFile, USER_CONFIG_DEFAULTS } from "./config-schema.js";

const parse = (scenarios?: unknown) => parseUserConfigFile({ version: USER_CONFIG_DEFAULTS.version, browser: scenarios === undefined ? {} : { scenarios } });
it("keeps scenario replay disabled for old files and explicit disable; admits explicit opt-in", () => {
  expect(parse().browser).toHaveProperty("scenarios", { enabled: false });
  expect(parse({ enabled: false }).browser).toEqual(parse().browser);
  expect(parse({ enabled: true }).browser).toHaveProperty("scenarios", { enabled: true });
});
it.each([null, true, [], "yes", { enabled: "true" }, { enabled: null }])("rejects malformed scenario opt-in %j and accepts ordinary boolean", scenarios => {
  expect(() => parse(scenarios)).toThrow(/browser.scenarios/);
  expect(parse({ enabled: true }).browser).toHaveProperty("scenarios", { enabled: true });
});
