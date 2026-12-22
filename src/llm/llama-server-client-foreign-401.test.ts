import { scrubError } from "../error-reporting/error-scrubber.js";
import { buildEnvelope } from "../error-reporting/sentry-envelope.js";
import { parseSentryDsn } from "../error-reporting/sentry-config.js";
import { describe, expect, it } from "vitest";
import { LlamaServerClient, LlamaServerError, keyRefusedError } from "./llama-server-client.js";
import type { OwnEngineState } from "./llama-own-engine-state.js";

/**
 * ATO-1732: a 401 on the managed chat port while our own model process is
 * not there comes from another program. The words say so; the error stays
 * a 401 `LlamaServerError` so Sentry grouping and hosts read it as before.
 */
function refusingClient(ownEngine: OwnEngineState, asked: string[] = []): LlamaServerClient {
  return new LlamaServerClient({
    baseUrl: "http://127.0.0.1:9931",
    apiKey: "our-key",
    completionRetries: 1,
    progressWatch: false,
    refreshApiKey: async () => null,
    ownEngineState: (url) => { asked.push(url); return ownEngine; },
    fetchImpl: (async () =>
      new Response(JSON.stringify({ error: { code: 401, message: "Invalid API Key" } }), { status: 401 })) as typeof fetch,
  });
}

async function refusal(client: LlamaServerClient): Promise<LlamaServerError> {
  const err = await client.complete({ prompt: "p" }).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(LlamaServerError);
  return err as LlamaServerError;
}

describe("LlamaServerClient on a 401 with our engine gone (ATO-1732)", () => {
  it("says another program answers, still as a 401", async () => {
    const asked: string[] = [];
    const err = await refusal(refusingClient("gone", asked));
    expect(err.status).toBe(401);
    expect(err.message).toContain("Another program answers on the local model's address");
    expect(err.message).toContain("localModels.managed.port");
    expect(err.message).not.toContain("atomic-agent models start");
    expect(asked).toContain("http://127.0.0.1:9931/completion");
  });

  it("does the same for the stream's opening request", async () => {
    const stream = refusingClient("gone").completeStream({ prompt: "p" });
    const err = await stream.next().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlamaServerError);
    expect((err as LlamaServerError).status).toBe(401);
    expect((err as LlamaServerError).message).toContain("Another program answers");
  });

  it("keeps the restart advice while our process is alive", async () => {
    const err = await refusal(refusingClient("running"));
    expect(err.status).toBe(401);
    expect(err.message).toContain("refused the agent's key");
    expect(err.message).toContain("atomic-agent models start");
    expect(err.message).not.toContain("Another program");
  });

  it("keeps the restart advice when the engine state is unknown", async () => {
    const err = await refusal(refusingClient("unknown"));
    expect(err.message).toContain("atomic-agent models start");
    expect(err.message).not.toContain("Another program");
  });

  it("keeps the restart advice, and says so on the error, when our Core's record claims the port (ATO-2460)", async () => {
    const err = await refusal(refusingClient("core_session"));
    expect(err.message).toContain("atomic-agent models start");
    expect(err.message).not.toContain("Another program");
    expect(err.ownEngine).toBe("core_session");
  });
});

describe("keyRefusedError with our engine gone (ATO-1732)", () => {
  it("explains conflicting IPv4 and IPv6 listeners without echoing the unverified response", () => {
    const refused = new LlamaServerError("D:\\SENTINEL\\app.exe", 401, "http://127.0.0.1:9931/completion");
    const error = keyRefusedError(refused, false, "running", true);
    expect(error.message).toContain("127.0.0.1");
    expect(error.message).toContain("[::]");
    expect(error.message).not.toMatch(/[\\/]|SENTINEL/);
  });
  const refused = new LlamaServerError("llama-server returned http 401: Invalid API Key", 401, "http://127.0.0.1:9931/completion");

  it("keeps the status but discards foreign words and cause", () => {
    for (const keySent of [true, false]) {
      const err = keyRefusedError(refused, keySent, "gone");
      expect(err).toBeInstanceOf(LlamaServerError);
      expect(err.status).toBe(401);
      expect(err.url).toBe(refused.url);
      expect(err.message).not.toContain("Invalid API Key");
      expect(err.message).toContain("Another program answers");
      expect((err as Error & { cause?: unknown }).cause).toBeUndefined();
    }
  });
});

it("preserves the closed provider code for a foreign 401 without copying its body or cause", () => {
  const refused = new LlamaServerError("private foreign text", 401, "http://127.0.0.1:9931/completion", false, "authentication_error", { body: { type: "private_body" }, cause: new Error("private cause") });
  const error = keyRefusedError(refused, false, "gone");
  expect(error.code).toBe("authentication_error");
  expect(error.status).toBe(401);
  expect(error.body).toEqual({ type: "authentication_error" });
  expect(error.cause).toBeUndefined();
  expect(error.message).not.toContain("private");
});

it.each(["running", "unknown", "gone"] as const)("keeps upstream_error_type without credentials when the engine is %s", state => {
  const key = "sk-or-v1-" + "abcdef0123456789".repeat(4);
  const refused = new LlamaServerError(`Rejected ${key}`, 401, "http://127.0.0.1:9931/completion", false, "authentication_error", { body: { type: "authentication_error" }, cause: new Error(key) });
  const error = keyRefusedError(refused, true, state);
  const { body } = buildEnvelope(parseSentryDsn("https://pub@o1.ingest.sentry.io/7")!, scrubError(error, { source: "llm_failure" }), { installId: "fixture", release: "test", platform: "win32" });
  const event = JSON.parse(body.trim().split("\n")[2]!);
  expect(event.tags.upstream_error_type).toBe("authentication_error");
  expect(body).not.toContain(key);
});
it("does not promote an unreviewed foreign code into an upstream type", () => {
  const key = "sk-or-v1-" + "abcdef0123456789".repeat(4);
  const error = keyRefusedError(new LlamaServerError(key, 401, "http://127.0.0.1:9931/completion", false, key), true, "gone");
  expect(scrubError(error, { source: "llm_failure" }).upstreamErrorType).toBeUndefined();
  expect(JSON.stringify(scrubError(error, { source: "llm_failure" }))).not.toContain(key);
});
