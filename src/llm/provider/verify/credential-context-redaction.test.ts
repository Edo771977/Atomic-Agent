import { expect, it } from "vitest";
import { redactProviderDetail, redactProviderError } from "./redact-provider-detail.js";

it.each(["1", "x", "ab"])("keeps diagnostic numbers and words for a %s credential", key => {
  const text = "only 1 is allowed; must be 1; x marks the step; ab is an alias";
  expect(redactProviderDetail(text, key)).toBe(text);
});
it.each(["1", "x", "ab"])("masks %s in credential-labelled contexts", key => {
  for (const text of [`Bearer ${key}`, `key=${key}`, `api_key: "${key}"`, `Authorization: Bearer ${key}`]) {
    expect(redactProviderDetail(text, key)).not.toContain(key);
  }
  const error = redactProviderError({ api_key: key, Authorization: `Bearer ${key}`, message: "only 1 is allowed" }, key);
  expect(error).toMatchObject({ api_key: "***", Authorization: "Bearer ***", message: "only 1 is allowed" });
});
