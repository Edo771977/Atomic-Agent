import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAiProvider } from "./openai-provider.js";
import { forgetLearnedModelParams } from "./model-params.js";

afterEach(() => forgetLearnedModelParams());
const formats = [
  { error: { message: "Unrecognized request argument supplied: temperature" } },
  { detail: [{ loc: ["body", "temperature"], msg: "Extra inputs are not permitted", type: "extra_forbidden" }] },
  { error: { message: "temperature: Extra inputs are not permitted" } },
  { error: { message: "[{'type': 'extra_forbidden', 'loc': ('body', 'temperature'), 'msg': 'Extra inputs are not permitted', 'input': 0.2}]" } },
];
function client(body: unknown) {
  const sent: Record<string, unknown>[] = [];
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return sent.length === 1 ? new Response(JSON.stringify(body), { status: 400 })
      : new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }));
  });
  return { sent, fetchImpl, provider: new OpenAiProvider({ id: "formats", baseUrl: "https://formats.example", apiKey: "", defaultChatModel: "vendor/alias", fetchImpl: fetchImpl as typeof fetch }) };
}
describe("real chat temperature refusals", () => {
  it.each(formats)("retries once without temperature for %j", async body => {
    const { provider, fetchImpl, sent } = client(body);
    await expect(provider.complete({ prompt: "hello", temperature: 0.2 })).resolves.toMatchObject({ content: "ok" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sent[0]).toHaveProperty("temperature");
    expect(sent[1]).not.toHaveProperty("temperature");
  });
  it.each([
    { error: { message: "Invalid max_tokens", request: { prompt: "temperature is not supported" } } },
    { error: { message: 'Invalid prompt: "temperature is not supported"' } },
    { detail: [{ loc: ["body", "prompt"], msg: "Extra inputs are not permitted", input: "temperature is not supported" }] },
    { error: { message: "[{'type': 'extra_forbidden', 'loc': ('body', 'prompt'), 'msg': 'Extra inputs are not permitted', 'input': 'temperature is not supported'}]" } },
  ])("does not learn from rejected prompt text: %j", async body => {
    const { provider, fetchImpl } = client(body);
    await expect(provider.complete({ prompt: "temperature is not supported", temperature: 0.2 })).rejects.toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
