import { expect, it } from "vitest";
import { maskSecretsDeep } from "./secret-detector.js";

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
