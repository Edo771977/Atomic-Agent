import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { StdioProtocol } from "./stdio-protocol.js";
import { MessageRouter } from "./message-router.js";
import { sessionFailedPayload } from "./session-failed-payload.js";

describe("W2.1 client error boundary", () => {
  const privateText = "fixture-private-token at C:\\private\\account and /home/operator/private-file";
  it("does not publish thrown text, causes or stacks in router responses and events", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let wire = "";
    output.on("data", chunk => { wire += chunk.toString(); });
    const protocol = new StdioProtocol({ input, output });
    const router = new MessageRouter(protocol);
    const error = new TypeError(privateText, { cause: new Error(privateText) });
    router.register("send_message", () => { throw error; });
    input.write(JSON.stringify({ kind: "request", id: "request", type: "send_message", payload: {} }) + "\n");
    await new Promise<void>(resolve => setImmediate(resolve));
    const frames = wire.trim().split("\n").map(line => JSON.parse(line));
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({ ok: false, error: { code: "handler_failed" } });
    expect(wire).not.toContain("fixture-private-token");
    expect(wire).not.toContain("private");
    expect(wire).not.toContain("stack");
    expect(error).toBeInstanceOf(TypeError);
    input.destroy(); output.destroy();
  });
  it("keeps the category while withholding private session failure text", () => {
    const error = new TypeError(privateText);
    const payload = sessionFailedPayload("s", error, "transport", { localModelConfigured: true });
    expect(payload.category).toBe("transport");
    expect(JSON.stringify(payload)).not.toContain("private");
    expect(error.message).toBe(privateText);
  });
});
