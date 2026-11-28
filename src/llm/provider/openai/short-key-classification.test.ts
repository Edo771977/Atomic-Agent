import { afterEach, expect, it, vi } from "vitest";
import { OpenAiProvider } from "./openai-provider.js";
import { forgetLearnedModelParams } from "./model-params.js";
import { redactProviderDetail } from "../verify/redact-provider-detail.js";
import { isRequestSizeRejection, readContextLengthFromRejection } from "../../reliability/request-size-rejection.js";

afterEach(() => forgetLearnedModelParams());
it.each([
  ["x", { detail: [{ loc: ["body", "temperature"], msg: "Extra inputs are not permitted" }] }, undefined],
  ["a", { error: { message: "Unsupported parameter: 'temperature'" } }, undefined],
  ["1", { error: { message: "invalid temperature: only 1 is allowed; temperature must be 1" } }, 1],
] as const)("learns the unmodified refusal before hiding short key %s", async (key, refusal, temperature) => {
  const sent: Record<string, unknown>[] = [];
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return sent.length === 1 ? new Response(JSON.stringify(refusal), { status: 400 })
      : new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }));
  });
  const provider = new OpenAiProvider({ id: "short", baseUrl: "https://short.example", apiKey: key,
    defaultChatModel: "vendor/alias", fetchImpl: fetchImpl as typeof fetch });
  await expect(provider.complete({ prompt: "hello", temperature: 0.2 })).resolves.toMatchObject({ content: "ok" });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  if (temperature === undefined) expect(sent[1]).not.toHaveProperty("temperature");
  else expect(sent[1]?.temperature).toBe(temperature);
});
it("retains numeric context evidence without exposing the numeric credential", async () => {
  const provider = new OpenAiProvider({ id: "context", baseUrl: "https://short.example", apiKey: "1",
    defaultChatModel: "vendor/alias", fetchImpl: async () => new Response(JSON.stringify({ error: {
      message: "maximum context length is 1 tokens", type: "context_length_exceeded",
    } }), { status: 400 }) });
  const error = await provider.complete({ prompt: "hello" }).catch(e => e);
  expect(isRequestSizeRejection(error)).toBe(true);
  expect(readContextLengthFromRejection(error)).toBe(1);
  expect(error.message).toContain("maximum context length is *** tokens");
});
it("classifies the refused tool schema before hiding a schema-shaped credential", async () => {
  const sent: Record<string, unknown>[] = [];
  const provider = new OpenAiProvider({ id: "tools", baseUrl: "https://short.example", apiKey: "schema",
    defaultChatModel: "vendor/alias", fetchImpl: async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return sent.length === 1 ? new Response(JSON.stringify({ error:
        "JSON schema error at #/tools/0/function/parameters: schema must be an object" }), { status: 500 })
        : new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }));
    } });
  await expect(provider.complete({ prompt: "hello", tools: [{ type: "function", function: {
    name: "lookup", parameters: { type: "object", properties: {} },
  } }] })).resolves.toMatchObject({ content: "ok" });
  expect(sent).toHaveLength(2);
  expect(sent[1]?.tools ?? []).toHaveLength(0);
});
it.each(["x", "a", "1", "none"])("masks whole short credential %s without damaging surrounding words", key => {
  const prose = "Extra parameter temperature maximum context tokens schema noneSuch xray";
  expect(redactProviderDetail(prose, key)).toBe(prose);
  expect(redactProviderDetail(`Bearer ${key}; key="${key}", prefix${key}suffix`, key))
    .toBe(`Bearer ***; key="***", prefix${key}suffix`);
});
