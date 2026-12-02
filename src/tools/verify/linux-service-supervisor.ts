import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import net from "node:net";
import { createInterface } from "node:readline";

interface ProbeRequest {
  port?: number;
  url?: string;
  method?: string;
  body?: string;
  headers?: Record<string, string>;
}

async function probe(request: ProbeRequest): Promise<{ status: number; body: string }> {
  if (request.port !== undefined) {
    const port = request.port;
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        resolve({ status: 200, body: "" });
      });
      socket.once("error", reject);
      socket.setTimeout(1000, () => socket.destroy(new Error("probe timed out")));
    });
  }
  if (request.url === undefined) throw new Error("the service probe requires a port or URL");
  const response = await fetch(request.url, {
    method: request.method,
    body: request.body,
    headers: request.headers,
    signal: AbortSignal.timeout(10_000),
  });
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.length;
    if (bytes > 2 * 1024 * 1024) throw new Error("the sandbox service response exceeded the probe limit");
    chunks.push(Buffer.from(chunk));
  }
  return { status: response.status, body: Buffer.concat(chunks).toString("utf8") };
}

/** Fixed relay for the host verifier and the service sharing this Bubblewrap sandbox. */
export async function serveLinuxServiceProbe([command, ...args]: readonly string[]): Promise<number> {
  if (process.platform !== "linux" || process.ppid !== 1 || process.env.ATOMIC_AGENT_TOOL_CHILD !== "1" ||
      readFileSync("/proc/1/comm", "utf8").trim() !== "bwrap" || !command) {
    process.stderr.write("Safe Mode: the verify service probe must be launched inside its Bubblewrap sandbox.\n");
    return 1;
  }
  return await new Promise(resolve => {
    // Only the trusted supervisor owns the protocol stream. The service's stdout
    // is a separate pipe and is always encoded as a log frame.
    const service = spawn(command, args, { stdio: ["ignore", "pipe", "inherit"] });
    const send = (frame: object) => process.stdout.write(JSON.stringify(frame) + "\n");
    service.stdout.setEncoding("utf8").on("data", (stdout: string) => {
      if (!send({ stdout })) {
        service.stdout.pause();
        process.stdout.once("drain", () => service.stdout.resume());
      }
    });
    const lines = createInterface({ input: process.stdin });
    lines.on("line", async (line: string) => {
      if (Buffer.byteLength(line) > 2 * 1024 * 1024) return;
      let id: number | undefined;
      try {
        const message = JSON.parse(line) as { id: number; request: ProbeRequest };
        id = message.id;
        const result = await probe(message.request);
        send({ id, result });
      } catch (error) {
        send({ id, error: error instanceof Error ? error.message : "service probe failed" });
      }
    });
    const fail = (error: Error): void => {
      process.stderr.write(`${error.message}\n`);
      resolve(1);
    };
    service.once("error", fail);
    service.once("close", code => { lines.close(); resolve(code ?? 1); });
  });
}
