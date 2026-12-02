import { describe, expect, it } from "vitest";
import { LlamaServerClient, LlamaServerError, parseSseErrorEvent } from "./llama-server-client.js";
import { readServerContextCounts } from "./reliability/request-size-rejection.js";
import { isCommittedContextOverflow } from "./reliability/request-size-evidence.js";
import { planOverflowCompaction } from "../agent/turn/overflow-compaction.js";
import { planSizeRejectionRepack } from "../agent/turn/size-rejection-recovery.js";

/**
 * ATO-1279: a stream the server cuts after answering is marked
 * `midStream`, so the agent loop can retry the step once. A failure
 * before the body opened, our own deadline and the caller's abort are
 * not marked.
 */
function fetchReturning(make: () => Response): typeof fetch {
  return (async () => make()) as unknown as typeof fetch;
}

function streamOf(chunks: string[], failWith?: Error): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      if (failWith !== undefined) controller.error(failWith);
      else controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function drain(client: LlamaServerClient, signal?: AbortSignal): Promise<unknown> {
  try {
    const iterator = client.completeStream({ prompt: "hi", ...(signal ? { signal } : {}) });
    while (!(await iterator.next()).done) {
      // keep reading
    }
    return null;
  } catch (err) {
    return err;
  }
}

describe("parseSseErrorEvent", () => {
  it("reads llama.cpp's `error:` event and a data payload carrying `error`", () => {
    expect(
      parseSseErrorEvent('error: {"code":500,"message":"failed to decode","type":"server_error"}'),
    ).toEqual({ status: 500, detail: "failed to decode", type: "server_error" });
    expect(
      parseSseErrorEvent('data: {"error":{"code":503,"message":"Loading model","type":"unavailable_error"}}'),
    ).toEqual({ status: 503, detail: "Loading model", type: "unavailable_error" });
    expect(parseSseErrorEvent('data: {"error":"boom"}')).toEqual({ status: 500, detail: "boom" });
    expect(
      parseSseErrorEvent('data: {"error":{"code":400,"message":"too long","type":"exceed_context_size_error"}}'),
    ).toEqual({
      status: 400, detail: "too long", type: "exceed_context_size_error",
      overflow: { rejected: true, namesContext: true, contextLength: null, counts: {} },
    });
  });

  it("keeps an overflow's n_ctx and n_prompt_tokens (ATO-2420)", () => {
    expect(
      parseSseErrorEvent(
        'error: {"code":400,"message":"the request exceeds the available context size, try increasing it",' +
          '"type":"exceed_context_size_error","n_prompt_tokens":40123,"n_ctx":32768}',
      ),
    ).toEqual({
      status: 400,
      detail: "the request exceeds the available context size, try increasing it",
      type: "exceed_context_size_error",
      overflow: {
        rejected: true, namesContext: true, contextLength: 32_768,
        counts: { contextWindow: 32_768, promptTokens: 40_123 },
      },
    });
  });

  it("is null for ordinary events", () => {
    expect(parseSseErrorEvent('data: {"content":"hi","stop":false}')).toBeNull();
    expect(parseSseErrorEvent("data: [DONE]")).toBeNull();
    expect(parseSseErrorEvent(": keep-alive")).toBeNull();
  });
});

describe("LlamaServerClient.completeStream: CRLF framing", () => {
  it("reads events separated by CRLF, including a boundary split across reads", async () => {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999",
      progressWatch: false,
      fetchImpl: fetchReturning(() =>
        streamOf([
          'data: {"content":"hel","stop":false}\r\n\r',
          '\ndata: {"content":"lo","stop":false}\r\n\r\n',
          'data: {"content":"","stop":true}\r\n\r\n',
        ]),
      ),
    });
    const iterator = client.completeStream({ prompt: "hi" });
    const deltas: string[] = [];
    for (;;) {
      const step = await iterator.next();
      if (step.done) {
        expect(step.value.content).toBe("hello");
        break;
      }
      if (step.value.delta.length > 0) deltas.push(step.value.delta);
    }
    expect(deltas).toEqual(["hel", "lo"]);
  });

  async function collect(chunks: string[]) {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999",
      progressWatch: false,
      fetchImpl: fetchReturning(() => streamOf(chunks)),
    });
    const iterator = client.completeStream({ prompt: "hi" });
    const steps: { delta: string; done: boolean }[] = [];
    for (;;) {
      const step = await iterator.next();
      if (step.done) return { steps, result: step.value };
      steps.push({ delta: step.value.delta, done: step.value.done });
    }
  }

  it("reads CR-only framing through EOF, keeping the final stop event", async () => {
    const { steps, result } = await collect([
      'data: {"content":"hel","stop":false}\r\r',
      'data: {"content":"lo","stop":false}\r\r',
      'data: {"content":"","stop":true}\r\r',
    ]);
    expect(steps.filter((s) => s.delta.length > 0).map((s) => s.delta)).toEqual([
      "hel",
      "lo",
    ]);
    expect(steps.at(-1)).toEqual({ delta: "", done: true });
    expect(result.stop).toBe(true);
    expect(result.content).toBe("hello");
  });

  it("reads a final stop event the server closed without a blank line", async () => {
    const { steps, result } = await collect([
      'data: {"content":"hi","stop":false}\r\r',
      'data: {"content":"","stop":true}\r',
    ]);
    expect(steps.at(-1)).toEqual({ delta: "", done: true });
    expect(result.stop).toBe(true);
    expect(result.content).toBe("hi");
  });

  it("reads an error event whose lines end in a bare CR", () => {
    expect(
      parseSseErrorEvent('event: x\rerror: {"code":503,"message":"busy"}'),
    ).toEqual({ status: 503, detail: "busy" });
  });
});

describe("LlamaServerClient.completeStream: a cut stream (ATO-1279)", () => {
  it("throws a mid-stream 500 for an error event inside the stream instead of ending empty", async () => {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999",
      progressWatch: false,
      fetchImpl: fetchReturning(() =>
        streamOf([
          'data: {"content":"hel","stop":false}\n\n',
          'error: {"code":500,"message":"failed to decode","type":"server_error"}\n\n',
        ]),
      ),
    });
    const err = await drain(client);
    expect(err).toBeInstanceOf(LlamaServerError);
    const failure = err as LlamaServerError;
    expect(failure.status).toBe(500);
    expect(failure.midStream).toBe(true);
    expect(failure.timedOut).toBe(false);
    expect(failure.body?.type).toBe("server_error");
  });

  it.each([true, false])("keeps a mid-stream overflow's counts for compaction (typed=%s)", async typed => {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999",
      progressWatch: false,
      fetchImpl: fetchReturning(() =>
        streamOf([
          'error: {"code":400,"message":"the request exceeds the available context size, try increasing it",' +
            (typed ? '"type":"exceed_context_size_error",' : "") + '"n_prompt_tokens":40123,"n_ctx":32768}\n\n',
        ]),
      ),
    });
    const err = (await drain(client)) as LlamaServerError;
    expect(err).toBeInstanceOf(LlamaServerError);
    expect(err.status).toBe(400);
    expect(err.body).toEqual({ type: "exceed_context_size_error", contextWindow: 32_768, promptTokens: 40_123 });
    expect(readServerContextCounts(err)).toEqual({ contextWindow: 32_768, promptTokens: 40_123 });
  });

  it("keeps typed overflow counts after output and marks the failure as committed", async () => {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999", progressWatch: false,
      fetchImpl: fetchReturning(() => streamOf([
        'data: {"content":"seen","stop":false}\r', '\n\r\n',
        'error: {"code":400,"type":"exceed_context_size_error","n_prompt_tokens":9134,"n_ctx":8192}\r\n\r\n',
      ])),
    });
    const error = await drain(client);
    expect(readServerContextCounts(error)).toEqual({ contextWindow: 8192, promptTokens: 9134 });
    expect(isCommittedContextOverflow(error)).toBe(true);
  });

  it.each([
    { status: 400, output: false },
    { status: 400, output: true },
    { status: 413, output: false },
    { status: 413, output: true },
  ])("replays a prose-only native context refusal only before output ($status, output=$output)", async ({ status, output }) => {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999", progressWatch: false,
      fetchImpl: fetchReturning(() => streamOf([
        ...(output ? ['data: {"content":"seen","stop":false}\n\n'] : []),
        `error: {"code":${status},"message":"maximum context length is 8192 tokens and the request exceeds it"}\n\n`,
      ])),
    });
    const error = await drain(client);
    expect(error).toBeInstanceOf(LlamaServerError);
    expect(readServerContextCounts(error)).toEqual({});
    const compaction = planOverflowCompaction({
      error, attempted: false, aborted: false, canCompact: true, promptTokens: 12000, believedWindow: null,
    });
    const repack = planSizeRejectionRepack({
      error, alreadyRetried: false, raisedCapRefused: false, transport: "native_tools",
      promptTokens: 12000, contextWindow: null, canFitWindow: true,
    });
    expect({
      committed: isCommittedContextOverflow(error),
      compactionWindow: compaction?.compactionWindow ?? null,
      repackWindow: repack?.contextWindow ?? null,
    }).toEqual({
      committed: output,
      compactionWindow: output ? null : 8192,
      repackWindow: output ? null : 8192,
    });
  });

  it("marks a connection that breaks while the body is read", async () => {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999",
      progressWatch: false,
      fetchImpl: fetchReturning(() =>
        streamOf(['data: {"content":"hel","stop":false}\n\n'], new TypeError("terminated")),
      ),
    });
    const err = (await drain(client)) as LlamaServerError;
    expect(err).toBeInstanceOf(LlamaServerError);
    expect(err.status).toBeNull();
    expect(err.midStream).toBe(true);
    expect(err.message).toContain("terminated");
  });

  it("does not mark a failure on the open", async () => {
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999",
      progressWatch: false,
      completionRetries: 0,
      fetchImpl: fetchReturning(() => new Response("boom", { status: 500 })),
    });
    const err = (await drain(client)) as LlamaServerError;
    expect(err).toBeInstanceOf(LlamaServerError);
    expect(err.status).toBe(500);
    expect(err.midStream).toBe(false);
  });

  it("does not mark the caller's abort", async () => {
    const controller = new AbortController();
    const abortError = Object.assign(new Error("aborted"), { name: "AbortError" });
    const client = new LlamaServerClient({
      baseUrl: "http://127.0.0.1:9999",
      progressWatch: false,
      fetchImpl: fetchReturning(() => {
        controller.abort();
        return streamOf(['data: {"content":"hel","stop":false}\n\n'], abortError);
      }),
    });
    const err = await drain(client, controller.signal);
    if (err instanceof LlamaServerError) expect(err.midStream).toBe(false);
  });
});
