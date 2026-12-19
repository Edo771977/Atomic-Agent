import { Agent, ClientRequest } from "node:http";
import type { Socket } from "node:net";
import { Duplex, PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { exchange, Refusal } from "./transport.js";

const target = { host: "127.0.0.1", port: 19091 };
const response = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function server(prefix: string | null) {
  const write = vi.fn();
  const socket = Object.assign(new Duplex({
    read() {},
    write(chunk, _, done) {
      write(chunk);
      done();
      queueMicrotask(() => this.push(response.slice(prefix?.length ?? 0)));
    },
  }), { remoteAddress: target.host, remotePort: target.port, connecting: false });
  vi.spyOn(Agent.prototype, "createConnection").mockImplementation(() => {
    if (prefix !== "") queueMicrotask(() => socket.push(prefix));
    return socket as unknown as Socket;
  });
  return { socket, write };
}

it.each([
  ["/props", response], ["/slots", response], ["/v1/chat/completions", response],
  ["/props", "HTTP/1."], ["/slots", null],
] as const)("rejects premature input on %s (%#) during verification", async (path, prefix) => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const { socket, write } = server(prefix);
  const verify = async () => {
    await new Promise(resolve => setTimeout(resolve, 500));
    if (prefix === response) throw new Refusal("identity");
  };
  const outcome = exchange(target, path, "fixture", new AbortController().signal, verify,
    path.startsWith("/v1") ? "{}" : undefined).catch(e => e);
  await vi.advanceTimersByTimeAsync(501);
  expect(await outcome).toMatchObject({ reason: "identity" });
  expect(socket.destroyed).toBe(true);
  expect(write).not.toHaveBeenCalled();
});

it("does not accept input inside end before it returns", async () => {
  const { socket } = server("");
  const end = ClientRequest.prototype.end;
  vi.spyOn(ClientRequest.prototype, "end").mockImplementation(function(this: ClientRequest) {
    socket.emit("data", Buffer.from("HTTP/1."));
    return Reflect.apply(end, this, []);
  });
  await expect(exchange(target, "/props", "fixture", new AbortController().signal, async () => {}))
    .rejects.toMatchObject({ reason: "identity" });
});

it("accepts an ordinary response after end", async () => {
  server("");
  await expect(exchange(target, "/props", "fixture", new AbortController().signal, async () => {})).resolves.toEqual({});
});

it("explicitly destroys a response delivered after verification refused", async () => {
  server("");
  let request: ClientRequest | undefined;
  const emit = ClientRequest.prototype.emit;
  vi.spyOn(ClientRequest.prototype, "emit").mockImplementation(function(this: ClientRequest, event, ...args) {
    request = this;
    return Reflect.apply(emit, this, [event, ...args]);
  });
  const result = exchange(target, "/props", "fixture", new AbortController().signal,
    async () => { throw new Refusal("identity"); });
  await expect(result).rejects.toMatchObject({ reason: "identity" });
  const late = Object.assign(new PassThrough(), { statusCode: 200, headers: {} });
  request!.emit("response", late);
  expect(late.destroyed).toBe(true);
  expect(late.listenerCount("data")).toBe(0);
});
