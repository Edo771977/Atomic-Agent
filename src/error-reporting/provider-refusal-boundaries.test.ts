import { describe, expect, it, vi } from "vitest";
import { captureError } from "./error-reporter.js";
import type { SentryClient } from "./sentry-client.js";
import { humanizeOpenAiHttpError, OpenAiHttpError } from "../llm/provider/openai/openai-http.js";
import { parseProviderErrorBody } from "../llm/provider/openai/parse-provider-error-body.js";
import { shouldAdvance } from "../llm/fallback/should-advance.js";

const cloud = "https://openrouter.ai/api/v1/chat/completions";
function refusal(status: number, message: string, url = cloud, code?: string) {
  const raw = JSON.stringify({ error: { message, code } });
  return new OpenAiHttpError("fixture", status, url, false, null, "fixture", undefined, { body: parseProviderErrorBody(raw) });
}
function captures(error: Error, source = "llm_failure") {
  const capture = vi.fn();
  captureError({ capture } as unknown as SentryClient, error, { source, category: "transport" });
  return capture.mock.calls.length;
}

describe("provider refusal delivery and presentation are independent", () => {
  it("suppresses only a proven account refusal in the turn reporter", () => {
    const known = refusal(401, "unrelated");
    expect(captures(known)).toBe(0);
    for (const url of ["", "invalid", "http://localhost:11434", "http://192.168.10.2", "https://example.test", "ftp://api.openai.com"]) {
      expect(captures(refusal(401, "key refused", url))).toBe(1);
    }
    expect(captures(known, "uncaughtException")).toBe(1);
    expect(captures(known, "tool_exec")).toBe(1);
    expect(captures(refusal(413, "too big"))).toBe(1);
  });

  it("keeps a structured content-policy rejection reportable", () => {
    expect(captures(refusal(403, "synthetic", cloud, "content_policy_violation"))).toBe(1);
  });
  it("shows a known tool capability refusal while retaining uncertain reports and fallback", () => {
    const known = refusal(400, "This model does not support tools.");
    expect(humanizeOpenAiHttpError(known)).toContain("Pick a model that supports tool calling");
    expect(captures(known)).toBe(1);
    const echoed = refusal(400, "User prompt was: This model does not support tools.");
    expect(humanizeOpenAiHttpError(echoed)).not.toContain("Pick a model that supports tool calling");
    expect(captures(echoed)).toBe(1);
    expect(shouldAdvance(known)).toEqual(shouldAdvance(echoed));
  });
});
