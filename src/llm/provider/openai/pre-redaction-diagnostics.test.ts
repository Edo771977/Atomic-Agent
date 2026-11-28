import { expect, it } from "vitest";
import { humanizeOpenAiHttpError, OpenAiHttpError, openAiPostJson } from "./openai-http.js";
import { isNativeShapeRejection } from "./openai-native-messages.js";
import { isInvalidParameterRejection } from "../../reliability/invalid-parameter-rejection.js";
import { classifyLocalServerError } from "../../reliability/local-server-error.js";

async function refused(apiKey: string, body: unknown, local = false): Promise<OpenAiHttpError> {
  try {
    await openAiPostJson({ baseUrl: local ? "http://127.0.0.1:1234" : "https://provider.example", apiKey,
      extraHeaders: {}, requestTimeoutMs: 1000, label: "provider", fetchImpl: async () => new Response(JSON.stringify(body), { status: 400 }),
    }, "/chat/completions", { model: "alias", messages: [] }, {});
  } catch (error) { if (error instanceof OpenAiHttpError) return error; throw error; }
  throw new Error("expected refusal");
}
it("keeps invalid-sampling classification when its parameter name is redacted", async () => {
  const error = await refused("temperature", { error: { message: "temperature must be between 0 and 1", param: "temperature" } });
  expect(error.message).not.toContain("temperature");
  expect(isInvalidParameterRejection(error)).toBe(true);
  expect(humanizeOpenAiHttpError(error)).toContain('"temperature" setting');
});
it("keeps native-shape classification when its marker is redacted", async () => {
  const error = await refused("tool_call_id", { error: { message: "invalid tool_call_id" } });
  expect(error.message).not.toContain("tool_call_id");
  expect(isNativeShapeRejection(error)).toBe(true);
});
it("keeps local context classification when its type is redacted", async () => {
  const error = await refused("exceed_context_size_error", { error: { type: "exceed_context_size_error", message: "Rejected." } }, true);
  expect(error.message).not.toContain("exceed_context_size_error");
  expect(classifyLocalServerError(error)?.code).toBe("local_context_exceeded");
  expect(humanizeOpenAiHttpError(error)).toContain("no longer fits");
});
it("keeps local tools classification and fixed advice when the flag is redacted", async () => {
  const error = await refused("--jinja", { error: { type: "invalid_request_error", message: "tools param requires --jinja flag" } }, true);
  expect(error.message).not.toContain("--jinja");
  expect(classifyLocalServerError(error)).toMatchObject({ code: "local_tools_unsupported", advice: expect.stringContaining("--jinja") });
});
