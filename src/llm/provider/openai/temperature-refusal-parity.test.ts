import { afterEach, describe, expect, it } from "vitest";
import { OpenAiProvider } from "./openai-provider.js";
import { forgetLearnedModelParams } from "./model-params.js";
import { parseTemperatureRefused } from "./allowed-temperature.js";
import { humanizeOpenAiHttpError, OpenAiHttpError } from "./openai-http.js";
import { httpErrorClassification } from "./http-error-classification.js";
import { invalidSamplingParameter } from "./invalid-parameter.js";
import { parseProviderErrorBody } from "./parse-provider-error-body.js";
import { isInvalidParameterRejection } from "../../reliability/invalid-parameter-rejection.js";
import { classifyFailure } from "../../reliability/classify-failure.js";
import { shouldAdvance } from "../../fallback/should-advance.js";

afterEach(() => forgetLearnedModelParams());
const openAiMessage = "Unsupported value: 'temperature' does not support 0.2 with this model. Only the default (1) value is supported.";
const refusalBodies = [
  { error: { message: openAiMessage, param: "temperature", code: "unsupported_value" } },
  { error: { message: openAiMessage } },
  ...["unsupported_value", "unsupported_parameter"].map(code => ({ error: { message: "The requested setting was rejected", param: "temperature", code } })),
  ...["unsupported_value", "unsupported_parameter"].flatMap(code =>
    ["prompt", "top_p"].map(param => ({ error: { message: openAiMessage, param, code } }))),
];

async function call(mode: "complete" | "completeStream", refusal: unknown): Promise<Record<string, unknown>[]> {
  const sent: Record<string, unknown>[] = [];
  const provider = new OpenAiProvider({ id: "azure-alias", baseUrl: "https://azure.example", apiKey: "azure-fixture-key",
    defaultChatModel: "my-azure-deployment", fetchImpl: async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      if (sent.length === 1) return new Response(JSON.stringify(refusal), { status: 400 });
      return mode === "complete" ? new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }))
        : new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":null}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
    } });
  const request = { prompt: "hello", temperature: 0.2 };
  if (mode === "complete") expect((await provider.complete(request)).content).toBe("ok");
  else {
    const chunks = [];
    for await (const chunk of provider.completeStream(request)) chunks.push(chunk);
    expect(JSON.stringify(chunks)).toContain("ok");
  }
  return sent;
}

describe.each(["complete", "completeStream"] as const)("OpenAI/Azure deployment aliases in %s", mode => {
  it("names temperature when its message overrides the top_p parameter during repair", async () => {
    const sent: Record<string, unknown>[] = [];
    const provider = new OpenAiProvider({ id: "azure-alias", baseUrl: "https://azure.example", apiKey: "azure-fixture-key",
      defaultChatModel: "my-azure-deployment", extraBody: { top_p: 0.9 }, fetchImpl: async (_url, init) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ error: { message: openAiMessage, param: "top_p", code: "unsupported_parameter" } }), { status: 400 });
      } });
    let caught: unknown;
    try {
      const request = { prompt: "hello", temperature: 0.2 };
      if (mode === "complete") await provider.complete(request);
      else for await (const _chunk of provider.completeStream(request)) { /* drain */ }
    } catch (error) { caught = error; }
    expect(sent).toHaveLength(2);
    expect(sent[0]?.temperature).toBe(0.2);
    expect(sent[1]).not.toHaveProperty("temperature");
    expect(sent[0]?.top_p).toBe(0.9);
    expect(sent[1]?.top_p).toBe(0.9);
    expect(caught).toBeInstanceOf(OpenAiHttpError);
    const diagnostic = humanizeOpenAiHttpError(caught as OpenAiHttpError);
    expect(diagnostic).toContain('did not accept the "temperature" setting');
    expect(diagnostic).not.toContain('did not accept the "top_p" setting');
  });
  it("still names top_p when only top_p is refused", async () => {
    const error = await call(mode, { error: { message: "Unsupported parameter: top_p", param: "top_p", code: "unsupported_parameter" } })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OpenAiHttpError);
    expect(humanizeOpenAiHttpError(error as OpenAiHttpError)).toContain('did not accept the "top_p" setting');
  });
  it.each(refusalBodies)("repairs the original or structured refusal once: %j", async body => {
    const sent = await call(mode, body);
    expect(sent).toHaveLength(2);
    expect(sent[0]?.temperature).toBe(0.2);
    expect(sent[1]).not.toHaveProperty("temperature");
    expect(sent[1]?.model).toBe("my-azure-deployment");
  });
  it.each([
    { error: { message: "Invalid max_tokens", request: { prompt: openAiMessage } } },
    { error: { message: `Invalid prompt: "${openAiMessage}"` } },
    { error: { message: `Invalid prompt: "${openAiMessage}"`, param: "prompt", code: "unsupported_value" } },
    { error: { message: "Unsupported parameter: top_p", param: "top_p", code: "unsupported_parameter" } },
    { error: { message: "top_k is unsupported; request had temperature: 0" } },
    { error: { message: "unsupported parameter: max_tokens; temperature: 0" } },
  ])("does not infer a temperature refusal from a prompt echo: %j", async body => {
    // A retry would consume the scripted success and resolve instead.
    await expect(call(mode, body)).rejects.toThrow();
  });
});

// Acceptance oracle captured from origin/main 31b37ca77. This parity corpus
// spans every refusal family, both word orders and the 80-character boundary.
function mainAccepted(text: string): boolean {
  const word = /\b(?:deprecated|no longer supported|not supported|unsupported|not allowed|not permitted|unknown (?:parameter|field)|unrecognized|removed)\b/gi;
  for (const match of text.matchAll(word)) {
    if (/temperature/i.test(text.slice(Math.max(0, match.index - 80), match.index + match[0].length + 80))) return true;
  }
  return false;
}
const families = ["deprecated", "no longer supported", "not supported", "unsupported", "not allowed", "not permitted", "unknown parameter", "unknown field", "unrecognized", "removed"];
const parity = [openAiMessage,
  ...families.flatMap(word => [`temperature setting: ${word}`, `${word}: temperature`, `temperature${" ".repeat(69)}${word}`]),
  "Unsupported parameter: 'temperature' is not supported with this model.",
  "Unrecognized request argument supplied: temperature",
  "The request body temperature field is not supported",
  "Request contains an unsupported value for temperature",
  "Request body contains unsupported temperature",
];
it.each(parity)("preserves main's accepted diagnostic: %s", text => {
  expect(mainAccepted(text)).toBe(true);
  expect(parseTemperatureRefused(JSON.stringify({ error: { message: text } }))).toBe(true);
});

// Main's HTTP classifier uses invalidSamplingParameter(rawBody, parsed.param).
// Keep that control evidence intact even when the displayed setting is repaired.
const fallbackBodies = [
  ...parity.map(message => ({ error: { message } })),
  ...refusalBodies,
  { error: { message: "Invalid max_tokens", request: { prompt: openAiMessage } } },
  { error: { message: `Invalid prompt: "${openAiMessage}"` } },
  { error: { message: `Invalid prompt: "${openAiMessage}"`, param: "prompt", code: "unsupported_value" } },
  { error: { message: "Unsupported parameter: top_p", param: "top_p", code: "unsupported_parameter" } },
  { error: { message: "top_k is unsupported; request had temperature: 0" } },
  { error: { message: "unsupported parameter: max_tokens; temperature: 0" } },
  { error: { message: "The 'temperature' field has been removed for this model." } },
  { error: { message: "Unsupported value: 'temperature' does not support 0.2 with this model.", param: "messages", code: "unsupported_value" } },
  { error: { message: "Unsupported parameter: temperature", param: "top_p", code: "unsupported_parameter" } },
  { error: { message: "top_p must be between 0 and 1", param: "top_p" } },
  { error: { message: "Invalid messages", param: "messages" } },
  { error: { message: "temperature must be between 0 and 1", param: "temperature" } },
  { error: { message: "temperature setting: removed", param: "messages", code: "unsupported_parameter" } },
  { detail: [{ loc: ["body", "temperature"], msg: "Extra inputs are not permitted" }] },
  { error: { message: "invalid temperature: only 1 is allowed for this model" } },
  { error: { message: "Invalid prompt", request: { temperature: "unsupported" } } },
  { error: { message: "Unexpected roles in messages." } },
  { error: { message: "Unsupported parameter: max_tokens", param: "max_tokens" } },
];

describe.each(["complete", "completeStream"] as const)("main fallback parity in %s", mode => {
  it.each(["k", "1", "ab", "abc", "Zx9q", "abc123x", "none", "temperature", "top_p"])("preserves classification and fallback for credential %j", async apiKey => {
    expect(fallbackBodies).toHaveLength(62);
    for (const body of fallbackBodies) {
      forgetLearnedModelParams();
      const raw = JSON.stringify(body);
      const expected = invalidSamplingParameter(raw, parseProviderErrorBody(raw).param);
      const provider = new OpenAiProvider({ id: "matrix", baseUrl: "https://matrix.example", apiKey,
        defaultChatModel: "alias", fetchImpl: async () => new Response(raw, { status: 400 }) });
      let caught: unknown;
      try {
        if (mode === "complete") await provider.complete({ prompt: "hello", temperature: 0.2 });
        else for await (const _chunk of provider.completeStream({ prompt: "hello", temperature: 0.2 })) { /* drain */ }
      } catch (error) { caught = error; }
      expect(caught, raw).toBeInstanceOf(OpenAiHttpError);
      expect(httpErrorClassification(caught)?.invalidSampling, raw).toBe(expected);
      expect(isInvalidParameterRejection(caught), raw).toBe(expected !== null);
      expect(classifyFailure(caught), raw).toBe("transport");
      expect(shouldAdvance(caught), raw).toEqual({ advance: expected === null, immediate: false });
    }
  });
});
