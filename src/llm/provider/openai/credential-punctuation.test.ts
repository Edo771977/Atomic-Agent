import { inspect } from "node:util";
import { expect, it } from "vitest";
import { OpenAiHttpError } from "./openai-http.js";
import { OpenAiProvider } from "./openai-provider.js";
import { redactProviderDetail, redactProviderError } from "../verify/redact-provider-detail.js";

const keys = ["k", "1", "ab", "abc", "Zx9q", "abc123x", "none"];
const forms = [
  "Incorrect API key provided: K. You can find your API key at …",
  "Invalid token: Bearer K.", "api_key: K.", "key K-revoked",
  "Unknown credential K_ …", "The key 'K' is invalid", '"access_token":"K"',
  "provided: K", "credential K", "token: K",
  ...[".", ",", ";", "-", ")", "'", '"'].flatMap(mark =>
    [" ", "", '"', "'"].map(after => `api_key: K${mark}${after}`)),
];

it.each(keys)("masks credential %j in every public HTTP error surface", async key => {
  for (const form of forms) {
    const message = form.replace("K", key);
    const safe = form.replace("K", "***");
    expect(redactProviderDetail(message, key), form).toBe(safe);
    const provider = new OpenAiProvider({ id: "fixture", baseUrl: "https://fixture.example", apiKey: key,
      defaultChatModel: "alias", fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status: 401 }) });
    let caught: unknown;
    try { await provider.complete({ prompt: "hello" }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    const error = caught as OpenAiHttpError;
    expect(error.body?.message, form).toBe(safe);
    expect(error.message, form).toContain(JSON.stringify(safe));
    expect(error.stack, form).toContain(JSON.stringify(safe));
    expect(inspect(error), form).not.toContain(message);
    expect(inspect(error), form).toContain("***");
  }
});

it.each(keys)("preserves ordinary text with credential %j", key => {
  for (const text of ["(1)", "must be 1", "a valid number", "only 1 is allowed", "Bearer authentication is required"]) {
    expect(redactProviderDetail(text, key)).toBe(text);
  }
  expect(redactProviderDetail(`prefix${key}suffix`, key)).toBe(`prefix${key}suffix`);
});

it.each(keys)("masks structured access_token and credential fields for %j", key => {
  expect(redactProviderError({ access_token: key, credential: key, token: key }, key))
    .toEqual({ access_token: "***", credential: "***", token: "***" });
});
