import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { isSea } from "node:sea";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import type { resolveInvocation } from "./spawn-verify-process.js";

interface ProbeRequest {
  port?: number;
  url?: string;
  method?: string;
  body?: string;
  headers?: Record<string, string>;
}

interface ProbeResult {
  status: number;
  body: string;
}

const MAX_PROBE_BYTES = 2 * 1024 * 1024;

/** A trusted launcher file needed when the source checkout sits under the hidden home. */
function linuxServiceSupervisorPath(): string | undefined {
  if (isSea()) return undefined;
  return fileURLToPath(new URL(import.meta.url.endsWith(".ts") ? "./linux-service-supervisor.ts" : "./linux-service-supervisor.js", import.meta.url));
}

export function linuxServiceInvocation(
  invocation: ReturnType<typeof resolveInvocation>,
): ReturnType<typeof resolveInvocation> {
  const args = [invocation.command, ...invocation.args];
  const supervisor = linuxServiceSupervisorPath();
  if (supervisor === undefined) return { ...invocation, command: process.execPath, args: ["--internal-verify-service", ...args] };
  // Read the fixed module before entering the namespace. A root launcher can
  // lose traversal rights on the original checkout when Bubblewrap drops caps.
  const source = readFileSync(supervisor, "utf8");
  const javascript = supervisor.endsWith(".ts") ? stripTypeScriptTypes(source) : source;
  const entry = `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`;
  return {
    ...invocation,
    command: process.execPath,
    args: ["--input-type=module", "-e",
      "const {serveLinuxServiceProbe} = await import(process.argv[1]); process.exit(await serveLinuxServiceProbe(process.argv.slice(2)));",
      "--", entry, ...args],
  };
}

/** Service output and probe results travel on separate tagged frames from the
 * supervisor. No pathname socket or host listener is accessible to the service. */
export function linuxProbeClient(input: Writable, output: Readable, onStdout: (chunk: string) => void) {
  let sequence = 0;
  let closed = false;
  const pending = new Map<number, (result?: ProbeResult, error?: Error) => void>();
  const finish = (): void => {
    closed = true;
    for (const settle of pending.values()) settle(undefined, new Error("the service probe pipe closed"));
  };
  const lines = createInterface({ input: output });
  lines.once("close", finish);
  input.on("error", finish);
  output.on("error", finish);
  lines.on("line", (line: string) => {
    try {
      const frame = JSON.parse(line) as { id?: number; result?: ProbeResult; error?: string; stdout?: string };
      if (typeof frame.stdout === "string") onStdout(frame.stdout);
      else if (frame.id !== undefined) pending.get(frame.id)?.(frame.result, frame.error ? new Error(frame.error) : undefined);
    } catch {
      finish();
    }
  });
  return async (request: ProbeRequest, signal: AbortSignal): Promise<ProbeResult> => {
    signal.throwIfAborted();
    if (closed) throw new Error("the service probe pipe closed");
    const id = ++sequence;
    const message = JSON.stringify({ id, request });
    if (Buffer.byteLength(message) > MAX_PROBE_BYTES) throw new Error("the service probe request exceeded the limit");
    return await new Promise((resolve, reject) => {
      const settle = (result?: ProbeResult, error?: Error): void => {
        pending.delete(id);
        signal.removeEventListener("abort", abort);
        if (error || !result) reject(error ?? new Error("invalid response from the service probe"));
        else resolve(result);
      };
      const abort = (): void => settle(undefined, signal.reason);
      pending.set(id, settle);
      signal.addEventListener("abort", abort, { once: true });
      input.write(message + "\n", err => { if (err) settle(undefined, err); });
    });
  };
}
