import { Agent, request } from "node:http";
import type { Socket } from "node:net";

export type Failure = "unavailable" | "not-local" | "identity" | "capability" | "busy" | "limits" | "timeout" | "malformed";
export class Refusal extends Error {
  constructor(readonly reason: Failure, readonly detail?: "registrazione del server attiva") {
    super(reason);
  }
}

export const MAX_TEXT = 16 * 1024;

// One connection per exchange. No dispatcher, env proxy, redirect or retry.
// Wait for the socket and check its owner before flushing even the bearer.
export function exchange(
  target: { host: string; port: number },
  path: string, key: string, signal: AbortSignal,
  verify: (socket: Socket) => Promise<void>, body?: string,
): Promise<unknown> {
  const agent = new Agent({ keepAlive: false, proxyEnv: {} });
  const cap = body ? MAX_TEXT + 4096 : 256 * 1024;
  return new Promise<unknown>((resolve, reject) => {
    const req = request({ ...target, agent, signal, path, method: body ? "POST" : "GET",
      maxHeaderSize: 4096, headers: {
        Authorization: "Bearer " + key, Connection: "close",
        ...(body && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }),
      },
    });
    function fail(error: unknown) {
      reject(error);
      req.destroy();
    }
    req.on("error", reject);
    req.once("socket", (socket: Socket) => {
      async function send() {
        if (socket.remoteAddress !== target.host || socket.remotePort !== target.port) throw new Refusal("identity");
        await verify(socket);
        signal.throwIfAborted();
        if (socket.destroyed) throw new Refusal("identity");
        req.end(body);
      }
      const connected = () => { void send().catch(fail); };
      if (socket.connecting) socket.once("connect", connected);
      else connected();
    });
    req.once("response", res => {
      res.on("error", reject);
      if (res.statusCode !== 200) return fail(new Refusal("unavailable"));
      if (Number(res.headers["content-length"]) > cap) return fail(new Refusal("limits"));
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > cap) return fail(new Refusal("limits"));
        chunks.push(chunk);
      });
      res.once("end", () => {
        try {
          resolve(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))));
        } catch { fail(new Refusal("malformed")); }
      });
    });
  }).finally(() => agent.destroy());
}
