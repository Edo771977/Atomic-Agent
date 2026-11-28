import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { LlamaServerClient, LlamaServerError } from "./llama-server-client.js";
import { extractSafeUpstreamErrorType } from "../error-reporting/error-scrubber.js";
const servers: Server[] = [];
afterEach(async () => { for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } });
describe.each(["running", "unknown"] as const)("echoing 401 while own engine is %s", state => {
  it("never retains a response echo in the message, body or nested cause after refresh", async () => {
    const received: string[] = [];
    const server = createServer((req, res) => {
      received.push(req.headers.authorization ?? "");
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: `echo ${req.headers.authorization}; foreign-response`, type: "foreign-identity" } }));
    });
    servers.push(server);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const client = new LlamaServerClient({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, apiKey: "configured-secret-123", refreshApiKey: async () => "refreshed-secret-123", ownEngineState: () => state, completionRetries: 1, progressWatch: false });
    const error = await client.complete({ prompt: "p" }).catch(e => e);
    expect(error).toBeInstanceOf(LlamaServerError);
    expect(received).toEqual(["Bearer configured-secret-123", "Bearer refreshed-secret-123"]);
    expect(error.message).toContain("refused the agent's key");
    for (let current = error; current; current = current.cause) {
      expect(current.message).not.toMatch(/configured-secret-123|refreshed-secret-123|foreign-response/);
      expect(JSON.stringify(current.body ?? {})).not.toContain("foreign-identity");
    }
  });
});

it("keeps only a closed provider type on an echoed 401", async () => {
  const client = new LlamaServerClient({ baseUrl: "http://127.0.0.1:19382", apiKey: "private-key-123",
    ownEngineState: () => "unknown", refreshApiKey: async () => null, completionRetries: 1, progressWatch: false,
    fetchImpl: async () => new Response(JSON.stringify({ error: { type: "authentication_error", message: "echo private-key-123", code: "foreign-name-private-key-123" } }), { status: 401 }),
  });
  const error = await client.complete({ prompt: "p" }).catch(e => e);
  expect(error.code).toBe("authentication_error");
  expect(extractSafeUpstreamErrorType(error)).toBe("authentication_error");
  expect(JSON.stringify(error)).not.toContain("private-key-123");
  expect(error.message).not.toContain("echo");
});

it.each(["silent", "oversized"])("bounds metadata reads from a %s 401 body", async kind => {
  const body = kind === "silent" ? new ReadableStream<Uint8Array>({ start() {} })
    : "x".repeat(8193) + '{"error":{"type":"authentication_error"}}';
  const client = new LlamaServerClient({ baseUrl: "http://127.0.0.1:19382", apiKey: "private-key-123",
    ownEngineState: () => "unknown", refreshApiKey: async () => null, completionRetries: 1, progressWatch: false,
    fetchImpl: async () => new Response(body, { status: 401 }),
  });
  const error = await client.complete({ prompt: "p" }).catch(e => e);
  expect(error).toBeInstanceOf(LlamaServerError);
  expect(extractSafeUpstreamErrorType(error)).toBeUndefined();
});
