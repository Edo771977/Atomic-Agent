import { expect, it } from "vitest";
import { parseUserConfigFile, USER_CONFIG_DEFAULTS } from "./config-schema.js";

const parse = (tools = {}) => parseUserConfigFile({ version: USER_CONFIG_DEFAULTS.version, tools }).tools;
it("leaves media text disabled in old and explicitly disabled configurations", () => {
  expect(parse()).toHaveProperty("mediaText", { enabled: false });
  expect(parse({ mediaText: { enabled: false } })).toEqual(parse());
});
it("enables media text only with a boolean opt-in", () => {
  expect(parse({ mediaText: { enabled: true } })).toHaveProperty("mediaText", { enabled: true });
});
it.each([null, [], true, { enabled: "true" }, { enabled: null }].map(mediaText => ({ mediaText })))("rejects malformed opt-in $mediaText", ({ mediaText }) => {
  expect(() => parse({ mediaText })).toThrow(/tools.mediaText/);
});

it("keeps local vision opt-in and validates both file paths", () => {
  const vision = {modelPath:"D:/my models/weights.gguf",mmprojPath:"E:/MODEL~1/proj.gguf"};
  expect(parse().mediaText).not.toHaveProperty("vision");
  expect(parse({mediaText:{vision}}).mediaText).toHaveProperty("vision",vision);
  for (const invalid of [null, [], {}, {...vision,modelPath:"relative"}, {...vision,mmprojPath:42}]) {
    expect(() => parse({mediaText:{vision:invalid}})).toThrow(/tools.mediaText.vision/);
  }
});
