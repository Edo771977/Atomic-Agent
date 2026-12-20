import { Agent, request } from "node:http";
import type { Socket } from "node:net";

export type Failure = "unavailable" | "not-local" | "identity" | "capability" | "busy" | "limits" | "timeout" | "malformed";
export const identityDetails = {
  acl: "cartella non protetta",
  group: "permessi di gruppo non verificabili: usa chmod g-w sulle cartelle del modello",
  writable: "cartella non protetta: scrivibile da altri utenti (chmod go-w)",
  owner: "cartella di proprietà di un altro utente",
  extra: "file estranei nella cartella del binario",
  library: "libreria diversa dall’elenco ammesso",
} as const;
export const windowsFfiRequired = "La visione locale su Windows richiede Node con FFI (verificato con 26.13.1 x64).";
export class Refusal extends Error {
  constructor(readonly reason: Failure, readonly detail?: typeof windowsFfiRequired | typeof identityDetails[keyof typeof identityDetails] | "memoria video insufficiente" | "Serve /usr/bin/setpriv (util-linux).") {
    super(reason);
  }
}

export const MAX_TEXT = 16 * 1024;

// One connection per exchange. No dispatcher, env proxy, redirect or retry.
// Wait for the socket and check its owner before flushing even the bearer.
export function exchange(
  target: { host: string; port: number },
  path: string, key: string, signal: AbortSignal,
  verify: (socket: Socket) => Promise<void>, body?: string, onSent?: () => void,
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
    let sent = false;
    let settled = false;
    function fail(error: unknown) {
      if (settled) return;
      settled = true;
      reject(error);
      req.destroy();
    }
    req.on("error", fail);
    req.once("socket", (socket: Socket) => {
      // Run before Node's HTTP parser, even for an incomplete status line.
      const early = () => {
        if (!sent) {
          fail(new Refusal("identity"));
          socket.destroy();
        }
      };
      socket.prependOnceListener("data", early);
      socket.prependOnceListener("end", early);
      socket.prependOnceListener("close", early);
      async function send() {
        if (socket.remoteAddress !== target.host || socket.remotePort !== target.port) throw new Refusal("identity");
        await verify(socket);
        signal.throwIfAborted();
        if (settled || socket.destroyed) throw new Refusal("identity");
        req.end(body);
        sent = true;
        if (!settled) onSent?.();
      }
      const connected = () => { void send().catch(fail); };
      if (socket.connecting) socket.once("connect", connected);
      else connected();
    });
    req.on("response", res => {
      res.on("error", fail);
      if (settled || !sent) {
        res.destroy();
        return fail(new Refusal("identity"));
      }
      if (res.statusCode !== 200) return fail(new Refusal("unavailable"));
      if (Number(res.headers["content-length"]) > cap) return fail(new Refusal("limits"));
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        if (settled) return;
        size += chunk.length;
        if (size > cap) return fail(new Refusal("limits"));
        chunks.push(chunk);
      });
      res.once("end", () => {
        if (settled || !sent) return;
        try {
          const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
          settled = true;
          resolve(value);
        } catch { fail(new Refusal("malformed")); }
      });
    });
  }).finally(() => agent.destroy());
}
