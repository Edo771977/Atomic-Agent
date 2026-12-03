import { describe, expect, it } from "vitest";

import type { LlmStreamParams } from "../agent/step-executor.js";
import type {
  CompletionRequest,
  PromptMessages,
} from "../llm/provider/completion-types.js";
import type { LlmProvider } from "../llm/provider/llm-provider.js";
import {
  fakeAnswer,
  fakeProvider,
} from "../llm/provider/fake-provider.fixture.js";
import { completeOnLink, openStreamOnLink } from "./llm-link-attempt.js";

const messages: PromptMessages = {
  system: "prefix",
  droppedSummary: null,
  turns: [{ kind: "user", text: "hi" }],
  tail: "tail",
};

const params: LlmStreamParams = {
  prompt: "flat",
  messages,
  grammar: 'root ::= "ok"',
  slotId: 0,
  sessionId: "s1",
  tools: [{ type: "function", function: { name: "reply" } }],
};

function recording(transport: "native_tools" | "grammar") {
  const requests: CompletionRequest[] = [];
  const provider: LlmProvider = fakeProvider(
    transport,
    transport,
    async (request) => {
      requests.push(request);
      return fakeAnswer(transport);
    },
  );
  return { requests, provider };
}

describe("llm-link-attempt — the structured prompt", () => {
  it("reaches a native-tools link, unary and streamed", async () => {
    const { requests, provider } = recording("native_tools");
    const deps = { resolveSlice: () => ({ provider, transport: "native_tools" as const }) };
    await completeOnLink(deps, params, "native_tools");
    expect(requests[0]?.messages).toBe(messages);
    expect(requests[0]?.tools).toEqual(params.tools);

    const { primed } = await openStreamOnLink(deps, params, "native_tools");
    for (;;) if ((await primed.rest.next()).done) break;
    expect(requests[1]?.messages).toBe(messages);
  });

  it("never reaches a grammar link, which gets the flat prompt and the GBNF", async () => {
    const { requests, provider } = recording("grammar");
    const deps = { resolveSlice: () => ({ provider, transport: "grammar" as const }) };
    await completeOnLink(deps, params, "grammar");
    expect(requests[0]).not.toHaveProperty("messages");
    expect(requests[0]?.grammar).toBe(params.grammar);
    expect(requests[0]?.prompt).toBe("flat");
  });

  it("forwards a caller's own request deadline on both transports", async () => {
    for (const transport of ["grammar", "native_tools"] as const) {
      const { requests, provider } = recording(transport);
      const deps = { resolveSlice: () => ({ provider, transport }) };
      await completeOnLink(deps, { ...params, requestTimeoutMs: 600_000 }, transport);
      await completeOnLink(deps, params, transport);
      expect(requests[0]?.requestTimeoutMs).toBe(600_000);
      expect(requests[1]).not.toHaveProperty("requestTimeoutMs");
    }
  });

  it("forwards the turn's final-report marker on both transports, and none when unset (issue #29)", async () => {
    for (const transport of ["grammar", "native_tools"] as const) {
      const { requests, provider } = recording(transport);
      const deps = { resolveSlice: () => ({ provider, transport }) };
      await completeOnLink(deps, { ...params, finalReport: true }, transport);
      await completeOnLink(deps, params, transport);
      expect(requests[0]?.finalReport).toBe(true);
      expect(requests[1]).not.toHaveProperty("finalReport");
    }
  });

  it("forwards a side call's temperature on both transports, and none when unset", async () => {
    for (const transport of ["grammar", "native_tools"] as const) {
      const { requests, provider } = recording(transport);
      const deps = { resolveSlice: () => ({ provider, transport }) };
      await completeOnLink(deps, { ...params, temperature: 0 }, transport);
      await completeOnLink(deps, params, transport);
      expect(requests[0]?.temperature).toBe(0);
      expect(requests[1]).not.toHaveProperty("temperature");
    }
  });
});

function answer(request: CompletionRequest) {
  return Promise.resolve({
    content: "ok",
    reasoningContent: "",
    stop: true,
    truncated: false,
    timing: { promptMs: 0, predictedMs: 0, promptTokens: 1, predictedTokens: 1 },
    cacheHitTokens: 0,
    slotId: request.slotId ?? -1,
    modelId: null,
  });
}

function grammarLink(seen: CompletionRequest[]): {
  deps: { resolveSlice: (id: string) => { provider: LlmProvider; transport: "grammar" } };
} {
  const provider = fakeProvider("local", "grammar", async (request) => {
    seen.push(request);
    return answer(request);
  });
  return {
    deps: { resolveSlice: () => ({ provider, transport: "grammar" as const }) },
  };
}

const base = { prompt: "p", grammar: 'root ::= "ok"', sessionId: "s" };

describe("grammar request fields on a llama-server link", () => {
  it("sends cache_prompt for a pinned slot and not for a bare -1", async () => {
    const seen: CompletionRequest[] = [];
    const { deps } = grammarLink(seen);
    await completeOnLink(deps, { ...base, slotId: 2 }, "local");
    await completeOnLink(deps, { ...base, slotId: -1 }, "local");
    expect(seen.map((r) => [r.slotId, r.cachePrompt])).toEqual([
      [2, true],
      [-1, false],
    ]);
  });

  it("lets a pending main-loop request ask for cache_prompt on -1 (F13)", async () => {
    // `-1` + `cache_prompt: true` is how llama-server is told to pick the
    // slot by prefix similarity and keep the prompt there; a side call's
    // bare `-1` stays uncached.
    const seen: CompletionRequest[] = [];
    const { deps } = grammarLink(seen);
    await completeOnLink(
      deps,
      { ...base, slotId: -1, cachePrompt: true },
      "local",
    );
    const { primed } = await openStreamOnLink(
      deps,
      { ...base, slotId: -1, cachePrompt: true },
      "local",
    );
    // The provider was already called by the time the stream is primed;
    // drain what is left so the generator closes.
    for await (const _chunk of primed.rest) {
      // drain
    }
    expect(seen.map((r) => [r.slotId, r.cachePrompt])).toEqual([
      [-1, true],
      [-1, true],
    ]);
  });

  it("honours an explicit cache_prompt: false on a pinned slot", async () => {
    const seen: CompletionRequest[] = [];
    const { deps } = grammarLink(seen);
    await completeOnLink(
      deps,
      { ...base, slotId: 1, cachePrompt: false },
      "local",
    );
    expect(seen[0]?.cachePrompt).toBe(false);
  });
});

describe("a thinking profile's lifted reply cap (ATO-1031)", () => {
  it("reaches a grammar link as its maxTokens when the request names no cap", async () => {
    const seen: CompletionRequest[] = [];
    const { deps } = grammarLink(seen);
    await completeOnLink(deps, { ...base, slotId: -1, localReplyCap: 32_768 }, "local");
    await completeOnLink(
      deps,
      { ...base, slotId: -1, localReplyCap: 32_768, maxTokens: 4_096 },
      "local",
    );
    expect(seen.map((r) => r.maxTokens)).toEqual([32_768, 4_096]);
  });

  it("never reaches a native-tools link", async () => {
    const { requests, provider } = recording("native_tools");
    const deps = { resolveSlice: () => ({ provider, transport: "native_tools" as const }) };
    await completeOnLink(deps, { ...params, localReplyCap: 32_768 }, "native_tools");
    expect(requests[0]).not.toHaveProperty("maxTokens");
  });
});

describe("llm-link-attempt — the request budget's view of an abandoned stream", () => {
  it("tells the scope how much reply text arrived before the stream ended without a result", async () => {
    const base = fakeProvider("native_tools", "native_tools", async () => fakeAnswer("native_tools"));
    const provider: LlmProvider = {
      ...base,
      async *completeStream() {
        yield { delta: "héllo", reasoningDelta: "ab", done: false };
        throw new DOMException("cancelled", "AbortError");
      },
    } as LlmProvider;
    const finished: unknown[][] = [];
    const scope = { softBound: false, beforeSend() {}, onResponse() {}, finish: (...args: unknown[]) => { finished.push(args); } };
    const deps = { resolveSlice: () => ({ provider, transport: "native_tools" as const }), requestBudget: () => scope };
    const { primed } = await openStreamOnLink(deps, params, "native_tools");
    await expect((async () => { for (;;) if ((await primed.rest.next()).done) break; })()).rejects.toThrow("cancelled");
    expect(finished).toEqual([[undefined, { outputBytes: Buffer.byteLength("héllo") + 2 }]]);
  });
});

describe("llm-link-attempt — closing a budgeted stream early", () => {
  it("closes the provider's stream when the consumer stops", async () => {
    const base = fakeProvider("native_tools", "native_tools", async () => fakeAnswer("native_tools"));
    let closed = false;
    const provider: LlmProvider = {
      ...base,
      async *completeStream() {
        try {
          yield { delta: "a", reasoningDelta: "", done: false };
          yield { delta: "b", reasoningDelta: "", done: false };
          return fakeAnswer("native_tools");
        } finally { closed = true; }
      },
    } as LlmProvider;
    const finished: unknown[][] = [];
    const scope = { softBound: false, beforeSend() {}, onResponse() {}, finish: (...args: unknown[]) => { finished.push(args); } };
    const deps = { resolveSlice: () => ({ provider, transport: "native_tools" as const }), requestBudget: () => scope };
    const { primed } = await openStreamOnLink(deps, params, "native_tools");
    await primed.rest.return(undefined as never);
    expect(closed).toBe(true);
    expect(finished).toEqual([[undefined, { outputBytes: 1 }]]);
  });
});

describe("llm-link-attempt — a per-turn model (ATO-1148)", () => {
  it("asks the pinned link's slice for the turn's model, unary and streamed", async () => {
    const base = recording("native_tools");
    const variant = recording("native_tools");
    const asked: Array<[string, string | undefined]> = [];
    const deps = {
      resolveSlice: async (id: string, model?: string) => {
        asked.push([id, model]);
        return { provider: model === "project-model" ? variant.provider : base.provider, transport: "native_tools" as const };
      },
    };
    const pinned: LlmStreamParams = { ...params, providerId: "cloud", model: "project-model" };

    await completeOnLink(deps, pinned, "cloud");
    const { primed } = await openStreamOnLink(deps, pinned, "cloud");
    for (;;) if ((await primed.rest.next()).done) break;

    expect(asked).toEqual([["cloud", "project-model"], ["cloud", "project-model"]]);
    expect(variant.requests).toHaveLength(2);
    expect(base.requests).toHaveLength(0);
  });

  it("gives no model to a link the request is not pinned to", async () => {
    const { provider } = recording("native_tools");
    const asked: Array<string | undefined> = [];
    const deps = { resolveSlice: (_id: string, model?: string) => { asked.push(model); return { provider, transport: "native_tools" as const }; } };
    await completeOnLink(deps, { ...params, model: "project-model" }, "chain-pick");
    await completeOnLink(deps, { ...params, providerId: "cloud", model: "project-model" }, "other");
    expect(asked).toEqual([undefined, undefined]);
  });
});

describe("llm-link-attempt — a session director's model (issue #37)", () => {
  it("asks a chain-picked link for the director's model, and only that link", async () => {
    const { provider } = recording("native_tools");
    const asked: Array<[string, string | undefined]> = [];
    const deps = {
      resolveSlice: (id: string, model?: string) => { asked.push([id, model]); return { provider, transport: "native_tools" as const }; },
      turnModel: (sessionId: string | undefined, providerId: string) =>
        sessionId === "s1" && providerId === "director-link" ? "model-d" : undefined,
    };
    await completeOnLink(deps, params, "director-link");
    await completeOnLink(deps, params, "other-link");
    const { primed } = await openStreamOnLink(deps, params, "director-link");
    for (;;) if ((await primed.rest.next()).done) break;
    // A pinned request's own model still wins on its link.
    await completeOnLink(deps, { ...params, providerId: "director-link", model: "pinned" }, "director-link");
    expect(asked).toEqual([
      ["director-link", "model-d"],
      ["other-link", undefined],
      ["director-link", "model-d"],
      ["director-link", "pinned"],
    ]);
  });
});

it("preserves the sampling pin on its local attempt only, for both unary and streaming", async () => {
  const local = recording("grammar");
  const remote = recording("native_tools");
  const deps = {
    resolveSlice: (providerId: string) => providerId === "grammar"
      ? { provider: local.provider, transport: "grammar" as const, serverKind: "llama_server" as const }
      : { provider: remote.provider, transport: "native_tools" as const },
  };
  const pinned = { ...params, providerId: "grammar", model: "fixture-local", temperature: 0 };
  await completeOnLink(deps, pinned, "grammar");
  const { primed } = await openStreamOnLink(deps, pinned, "grammar");
  for (;;) if ((await primed.rest.next()).done) break;
  await completeOnLink(deps, pinned, "native_tools");
  expect(local.requests.map(req => [req.localSamplingModelId, req.temperature])).toEqual([["fixture-local", 0], ["fixture-local", 0]]);
  expect(remote.requests[0]).not.toHaveProperty("localSamplingModelId");
  expect(remote.requests[0]?.temperature).toBe(0);
});
