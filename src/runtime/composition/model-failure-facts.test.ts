import { describe, expect, it, vi } from "vitest";

import type { AtomicAgentConfig } from "../../config/index.js";
import { repeatedEmptyCompletionError } from "../../agent/empty-completion-recovery.js";
import { ModelError } from "../../llm/index.js";
import { attachFailingLink } from "../../llm/fallback/failed-attempts.js";
import { scrubError } from "../../error-reporting/error-scrubber.js";
import { parseSentryDsn } from "../../error-reporting/sentry-config.js";
import { buildEnvelope } from "../../error-reporting/sentry-envelope.js";
import { describeLlmFailure } from "./llm-failure-context.js";
import { readCompletionFacts } from "./model-failure-facts.js";

/** Only the fields the description reads. */
function config(providers: Array<{ id: string; kind: string; baseUrl?: string; url?: string }>, active: string): AtomicAgentConfig {
  return {
    llm: { activeTextProvider: active, providers, activeEmbeddingProvider: "local-llama-embed", toolTransport: "auto" },
    localModels: { mode: "managed", url: "http://127.0.0.1:8080", managed: { engine: "atomic-core" } },
    paths: { localModelsDataDir: "/state/models" },
  } as unknown as AtomicAgentConfig;
}

function deps(cfg: AtomicAgentConfig) {
  return { readConfig: () => cfg, readDaemonPidState: vi.fn(() => "alive" as const) };
}

function emptyOnOllama(knownKind = true): ModelError {
  return new ModelError("empty", "model returned empty content", {
    transport: "native_tools",
    stage: "initial",
    completion: { finishReason: "stop", reasoningPresent: false, promptTokens: 4096, completionTokens: 0,
      ...(knownKind ? { serverKind: "ollama" as const } : {}) },
  });
}

/** ATO-2421: an empty answer's shape and its server reach the report. */
describe("describeLlmFailure: completion facts (ATO-2421)", () => {
  it("carries the facts and names an Ollama server behind a custom provider id", () => {
    const cfg = config([{ id: "my-box", kind: "openai", baseUrl: "http://localhost:11434/v1" }], "my-box");
    const error = emptyOnOllama();
    attachFailingLink(error, "my-box");
    const context = describeLlmFailure({ error }, deps(cfg));
    expect(context.completionFacts).toEqual({
      finishReason: "stop",
      reasoningPresent: false,
      promptTokens: 4096,
      completionTokens: 0,
      serverKind: "ollama",
    });
    expect(context.serverKind).toBe("ollama");
    expect(JSON.stringify(context)).not.toContain("model returned empty content");
  });

  it("reads the facts through the turn's doubled-empty wrapper", () => {
    const wrapped = repeatedEmptyCompletionError(emptyOnOllama());
    expect(readCompletionFacts(wrapped)?.promptTokens).toBe(4096);
  });

  it("keeps an immutable diagnostic separate from enumerable error fields", () => {
    const completion = { finishReason: "stop" as const, reasoningPresent: true, promptTokens: 7, completionTokens: 2 };
    const error = new ModelError("empty", "fixture", { completion });
    completion.promptTokens = 9;
    expect(readCompletionFacts(error)?.promptTokens).toBe(7);
    expect(Object.isFrozen(error.completion)).toBe(true);
    expect(Object.keys(error)).not.toContain("completion");
  });

  it("adds only closed tags to an envelope and preserves the existing fingerprint", () => {
    const cfg = config([{ id: "PRIVATE-PROVIDER", kind: "openai", baseUrl: "http://localhost:11434/v1" }], "PRIVATE-PROVIDER");
    const error = emptyOnOllama();
    attachFailingLink(error, "PRIVATE-PROVIDER");
    const dsn = parseSentryDsn("https://pub@o1.ingest.sentry.io/7")!;
    const meta = { installId: "fixture", release: "0", platform: "win32" };
    const context = describeLlmFailure({ error }, deps(cfg));
    const withFacts = buildEnvelope(dsn, scrubError(error, { source: "llm_failure", category: "model", llmFailure: context }), meta);
    const withoutFacts = buildEnvelope(dsn, scrubError(error, { source: "llm_failure", category: "model" }), meta);
    const payload = JSON.parse(withFacts.body.split("\n")[2]!);
    expect(payload.fingerprint).toEqual(JSON.parse(withoutFacts.body.split("\n")[2]!).fingerprint);
    expect(payload.tags).toMatchObject({
      provider_id: "unknown", finish_reason: "stop", reasoning_present: "no",
      served_prompt_tokens: "4096", served_reply_tokens: "unknown", server_kind: "ollama",
    });
    expect(withFacts.body).not.toContain("PRIVATE-PROVIDER");
    expect(withFacts.body).not.toContain("localhost");
    expect(withFacts.body).not.toContain("model returned empty content");
  });

  it("adds no facts and no server kind for an error that is not a model failure", () => {
    const cfg = config([{ id: "my-box", kind: "openai", baseUrl: "http://localhost:11434/v1" }], "my-box");
    const context = describeLlmFailure({ error: new Error("fetch failed") }, deps(cfg));
    expect(context.completionFacts).toBeUndefined();
    expect(context.serverKind).toBeUndefined();
  });

  it("ignores structural imitations without reading a completion accessor", () => {
    const read = vi.fn(() => ({ finishReason: "stop", reasoningPresent: true }));
    const error = Object.defineProperty(new Error("broken"), "completion", { get: read });
    expect(readCompletionFacts(error)).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it("omits server kind when only the active configuration or an unknown link is available", () => {
    const cfg = config([{ id: "my-box", kind: "openai", baseUrl: "http://localhost:11434/v1" }], "my-box");
    const error = emptyOnOllama(false);
    expect(describeLlmFailure({ error }, deps(cfg)).serverKind).toBeUndefined();
    attachFailingLink(error, "removed-link");
    expect(describeLlmFailure({ error }, deps(cfg)).serverKind).toBeUndefined();
  });

  it("uses the completion's category after the serving provider is removed", () => {
    const cfg = config([{ id: "up", kind: "openrouter" }], "up");
    const error = emptyOnOllama();
    attachFailingLink(error, "my-box");
    expect(describeLlmFailure({ error }, deps(cfg))).toMatchObject({ providerId: "my-box", serverKind: "ollama" });
  });
});
