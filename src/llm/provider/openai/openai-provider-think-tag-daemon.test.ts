import { describe, expect, it, vi } from "vitest";

import { OpenAiProvider } from "./openai-provider.js";

// ATO-2771: an Ollama cloud model run through the local daemon is
// proxied to Ollama Cloud, so it gets the same tag rewrite as
// `ollama.com` (issue #283) on every path: native chat, flat chat,
// image and audio describe calls. Local models stay byte-identical.

const PROMPT = "keep <think> and </thinking> as written";
const DAEMON = "http://127.0.0.1:11434";

function recordingFetch(content: string): { fetchImpl: typeof fetch; raw: () => string } {
  let sent = "";
  const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
    // The chat request; a side probe (if any) carries no messages.
    const body = String(init?.body ?? "");
    if (sent === "" && body.includes('"messages"')) sent = body;
    return new Response(
      JSON.stringify({
        model: "m",
        choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  return { fetchImpl, raw: () => sent };
}

function provider(
  id: string,
  baseUrl: string,
  model: string,
  fetchImpl: typeof fetch,
  messageShape: "native" | "flat" = "native",
): OpenAiProvider {
  return new OpenAiProvider({
    id,
    baseUrl,
    apiKey: "",
    defaultChatModel: model,
    supportsVision: true,
    supportsAudio: true,
    messageShape,
    fetchImpl,
  });
}

/** The raw request body of each path: native turn, flat turn, image, audio. */
async function sentOnEveryPath(id: string, baseUrl: string, model: string): Promise<string[]> {
  const out: string[] = [];
  for (const shape of ["native", "flat"] as const) {
    const { fetchImpl, raw } = recordingFetch("ok");
    await provider(id, baseUrl, model, fetchImpl, shape).complete({ prompt: PROMPT });
    out.push(raw());
  }
  {
    const { fetchImpl, raw } = recordingFetch("a cat");
    await provider(id, baseUrl, model, fetchImpl).describeImage({
      prompt: PROMPT,
      images: [{ id: 0, bytes: new Uint8Array([1]), mimeType: "image/png" }],
    });
    out.push(raw());
  }
  {
    const { fetchImpl, raw } = recordingFetch("hi");
    await provider(id, baseUrl, model, fetchImpl).describeAudio({
      prompt: PROMPT,
      audio: { bytes: new Uint8Array([1, 2, 3]), format: "mp3" },
    });
    out.push(raw());
  }
  return out;
}

describe("OpenAiProvider thinking tags for Ollama cloud models on the local daemon (ATO-2771)", () => {
  it("sends visible brackets for a :cloud or -cloud model on 127.0.0.1:11434", async () => {
    for (const model of ["deepseek-v4-flash:cloud", "gpt-oss:120b-cloud"]) {
      const bodies = await sentOnEveryPath("ollama", DAEMON, model);
      expect(bodies).toHaveLength(4);
      for (const raw of bodies) {
        expect(raw).toContain("keep [think] and [/thinking] as written");
        expect(raw).not.toMatch(/<\/?think(ing)?>/);
      }
    }
  });

  it("finds the daemon by port alone when the entry has another id", async () => {
    for (const raw of await sentOnEveryPath("my-ollama", DAEMON, "deepseek-v4-flash:cloud")) {
      expect(raw).toContain("keep [think] and [/thinking] as written");
    }
  });

  it("sends a plain local model on local Ollama verbatim", async () => {
    for (const raw of await sentOnEveryPath("ollama", DAEMON, "qwen3:8b")) {
      expect(raw).toContain(PROMPT);
      expect(raw).not.toContain("[think]");
    }
  });

  it("sends a -cloud model on a server that is not Ollama verbatim", async () => {
    for (const [id, baseUrl] of [
      ["llamacpp", "http://127.0.0.1:8080"],
      ["lmstudio", "http://localhost:1234"],
    ] as const) {
      for (const raw of await sentOnEveryPath(id, baseUrl, "my-model-cloud")) {
        expect(raw).toContain(PROMPT);
        expect(raw).not.toContain("[think]");
      }
    }
  });
});

it.each([
  ["qwen:7b", "gemma4:cloud", "keep [think] and [/thinking] as written"],
  ["gemma4:cloud", "qwen:7b", PROMPT],
])("uses image model %s -> %s for the on-wire tags", async (base, pin, expected) => {
  const { fetchImpl, raw } = recordingFetch("ok");
  await provider("ollama", DAEMON, base, fetchImpl).describeImage({
    model: pin, prompt: PROMPT, images: [{ id: 1, bytes: Uint8Array.of(1), mimeType: "image/png" }],
  });
  expect(JSON.parse(raw()).model).toBe(pin);
  expect(raw()).toContain(expected);
});

it("leaves a different provider kind on the same host and port byte-identical", async () => {
  const bodies: string[] = [];
  for (const baseUrl of [DAEMON, "http://localhost:9000"]) {
    const { fetchImpl, raw } = recordingFetch("ok");
    await new OpenAiProvider({ baseUrl, defaultChatModel: "fixture:cloud", apiKey: "", id: "fixture",
      providerKind: "qwen-openai-compatible", fetchImpl }).complete({ prompt: PROMPT, maxTokens: 32 });
    bodies.push(raw());
  }
  expect(bodies[0]).toBe(bodies[1]);
  expect(bodies[0]).toContain(PROMPT);
});

it("rewrites a hosted daemon on the standard port with the same destination rule as admission", async () => {
  for (const raw of await sentOnEveryPath("remote", "https://vps.example:11434", "gemma4:cloud")) {
    expect(raw).toContain("keep [think] and [/thinking] as written");
  }
});

it.each(["native", "flat"] as const)("preserves the input, wire bytes outside tags, and physical budget for %s streams", async shape => {
  const request = { prompt: PROMPT, maxTokens: 32 };
  const raws: string[] = [];
  for (const baseUrl of ["http://localhost:9000", DAEMON]) {
    const { fetchImpl, raw } = recordingFetch("ok");
    const client = provider("fixture", baseUrl, "gemma4:cloud", fetchImpl, shape);
    const budget = { beforeSend: vi.fn(), onResponse: vi.fn() };
    const stream = client.completeStream({ ...request, requestBudget: budget });
    for await (const _chunk of stream) { /* drive the entire stream */ }
    expect(budget.beforeSend).toHaveBeenCalledTimes(1);
    expect(budget.onResponse).toHaveBeenCalledWith(200);
    raws.push(raw());
  }
  expect(raws[0]).toContain(PROMPT);
  expect(raws[1]).toBe(raws[0]!.replaceAll(PROMPT, "keep [think] and [/thinking] as written"));
  expect(request.prompt).toBe(PROMPT);
});

it("keeps the native-tools catalog and stored history intact while rewriting message bytes", async () => {
  const request = {
    prompt: "flat",
    tools: [{ type: "function", function: { name: "fixture", description: "schema <think>" } }],
    messages: { system: "stable fixture prefix", droppedSummary: null, turns: [{ kind: "user" as const, text: PROMPT }], tail: "continue" },
  };
  const initial = JSON.stringify(request);
  const bodies: string[] = [];
  for (const baseUrl of ["http://localhost:9000", DAEMON]) {
    const { fetchImpl, raw } = recordingFetch("ok");
    await provider("fixture", baseUrl, "gemma4:cloud", fetchImpl).complete(request);
    bodies.push(raw());
  }
  expect(bodies[0]).toContain(PROMPT);
  expect(bodies[1]).toBe(bodies[0]!.replace(PROMPT, "keep [think] and [/thinking] as written"));
  expect(JSON.parse(bodies[1]!).tools).toEqual(request.tools);
  expect(JSON.stringify(request)).toBe(initial);
});
