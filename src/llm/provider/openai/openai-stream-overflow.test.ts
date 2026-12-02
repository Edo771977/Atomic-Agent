import { describe, expect, it } from "vitest";

import { createOpenAiStreamConsumer, OpenAiSseError } from "./openai-stream-consumer.js";
import { OpenAiHttpError } from "./openai-http.js";
import { OpenAiProvider } from "./openai-provider.js";
import { isConversationSizeRefusal, planOverflowCompaction } from "../../../agent/turn/overflow-compaction.js";
import { planSizeRejectionRepack } from "../../../agent/turn/size-rejection-recovery.js";
import {
  isRequestSizeRejection,
  readContextLengthFromRejection,
  readServerContextCounts,
} from "../../reliability/request-size-rejection.js";

/**
 * ATO-2420: llama.cpp (Atomic Chat on 1337, an external llama-server on
 * its OpenAI route) reports an overflow after the stream opened as an
 * `error:` event line, not a `data:` one. Read only for `data:` lines,
 * the stream ended as an empty reply and the overflow compaction never
 * ran; and the server's `n_ctx` / `n_prompt_tokens` were lost.
 */
const OVERFLOW_LINE =
  'error: {"code":400,"message":"the request exceeds the available context size, try increasing it",' +
  '"type":"exceed_context_size_error","n_prompt_tokens":40123,"n_ctx":32768}\n\n';

function bodyOf(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function drainError(body: string): Promise<unknown> {
  const consumer = createOpenAiStreamConsumer("delta_reasoning");
  const iterator = consumer.consume(bodyOf(body), undefined);
  try {
    for (;;) {
      const step = await iterator.next();
      if (step.done) return null;
    }
  } catch (err) {
    return err;
  }
}

async function providerError(text: string): Promise<OpenAiHttpError> {
  const provider = new OpenAiProvider({
    id: "atomic-chat", baseUrl: "http://127.0.0.1:1337/v1", apiKey: "", defaultChatModel: "fixture",
    fetchImpl: async () => new Response(text, { headers: { "content-type": "text/event-stream" } }),
  });
  let error: unknown;
  try {
    for await (const _chunk of provider.completeStream({ prompt: "fixture" })) { /* drain */ }
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(OpenAiHttpError);
  return error as OpenAiHttpError;
}

describe("a llama.cpp overflow inside an OpenAI-compatible stream (ATO-2420)", () => {
  it("throws on the `error:` line, with the status and the server's counts", async () => {
    const err = await drainError(OVERFLOW_LINE);
    expect(err).toBeInstanceOf(OpenAiSseError);
    const sse = err as OpenAiSseError;
    expect(sse.status).toBe(400);
    expect(sse.message).toBe("the request exceeds the available context size");
    expect(sse.overflow?.counts).toEqual({ contextWindow: 32_768, promptTokens: 40_123 });
  });

  it("reads the error wrapped in `error` the same way", async () => {
    const err = await drainError(
      'error: {"error":{"code":400,"message":"context size exceeded","n_ctx":8192}}\n\n',
    );
    expect(err).toBeInstanceOf(OpenAiSseError);
    expect((err as OpenAiSseError).status).toBe(400);
    expect((err as OpenAiSseError).overflow?.counts).toEqual({ contextWindow: 8192 });
  });

  it("is a context-size refusal whose counts the overflow compaction can read", async () => {
    const http = await providerError(OVERFLOW_LINE);
    expect(isRequestSizeRejection(http)).toBe(true);
    expect(readServerContextCounts(http)).toEqual({ contextWindow: 32_768, promptTokens: 40_123 });
    expect(readContextLengthFromRejection(http)).toBe(32_768);
  });

  it("uses typed evidence without prose and keeps decomposed lines and counts", async () => {
    const text = ': keep-alive\r\n\r\nerror: {"code":400,"type":"exceed_context_size_error",' +
      '"message":"private fixture", "n_ctx":32768,"n_prompt_tokens":40123}\r\n\r\n';
    const http = await providerError(text);
    expect(String(http)).not.toContain("private fixture");
    expect(readContextLengthFromRejection(http)).toBe(32768);
    expect(planOverflowCompaction({
      error: http, attempted: false, aborted: false, canCompact: true, promptTokens: 30000, believedWindow: null,
    })).toMatchObject({ source: "server_count", serverPromptTokens: 40123, compactionWindow: 24500 });
  });

  it("keeps overflow facts but refuses both replay paths after committed output", async () => {
    const text = 'data: {"choices":[{"index":0,"delta":{"content":"shown"}}]}\n\n' + OVERFLOW_LINE;
    const http = await providerError(text);
    expect(readServerContextCounts(http)).toEqual({ contextWindow: 32768, promptTokens: 40123 });
    expect(planOverflowCompaction({
      error: http, attempted: false, aborted: false, canCompact: true, promptTokens: 30000, believedWindow: null,
    })).toBeNull();
    expect(planSizeRejectionRepack({
      error: http, alreadyRetried: false, raisedCapRefused: false, transport: "native_tools",
      promptTokens: 30000, contextWindow: null, canFitWindow: true,
    })).toBeNull();
  });

  it("ignores unknown fields and does not treat unrelated status or malformed counts as overflow", async () => {
    expect(await drainError('error: {"code":503,"message":"context size exceeded","n_ctx":4096}\n\n')).toBeNull();
    expect(await drainError("error: some nonstandard text\n\n")).toBeNull();
    const http = await providerError('error: {"code":400,"type":"exceed_context_size_error","n_ctx":3.25,"n_prompt_tokens":1e40}\n\n');
    expect(readServerContextCounts(http)).toEqual({});
    expect(readContextLengthFromRejection(http)).toBeNull();
  });

  it.each([
    { messages: 1000, reply: 8134, conversation: false },
    { messages: 9000, reply: 134, conversation: true },
  ])("preserves the reply-reserve distinction from standard SSE data (messages=$messages)", async ({ messages, reply, conversation }) => {
    const raw = "maximum context length is 8192 tokens. You requested 9134 tokens " +
      `(${messages} in the messages, ${reply} in the completion). private fixture`;
    const error = await providerError(`data: ${JSON.stringify({ error: { code: 400, message: raw } })}\n\n`);
    expect(isRequestSizeRejection(error)).toBe(true);
    expect(readContextLengthFromRejection(error)).toBe(8192);
    expect(String(error)).not.toContain("private fixture");
    expect(String(error.cause)).not.toContain("private fixture");
    expect(isConversationSizeRefusal(error)).toBe(conversation);
  });

  it("still ignores an event with neither line", async () => {
    expect(await drainError(": keep-alive\n\n")).toBeNull();
  });
});
