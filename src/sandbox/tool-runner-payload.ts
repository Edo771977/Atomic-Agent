import { randomBytes } from "node:crypto";
import { chmodSync, mkdtempSync, rmdirSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolRunnerPayload } from "./tool-runner.js";

/** Payload bytes stay in memory, separate from argv, environment and stdin. */
export function writeToolRunnerPayload(payload: ToolRunnerPayload): { path: string; token: string; cleanup(): void } {
  const token = randomBytes(32).toString("hex");
  const directory = process.platform === "win32" ? undefined : mkdtempSync(join(tmpdir(), "atag-b-"));
  if (directory) chmodSync(directory, 0o700);
  const path = directory ? join(directory, "p.sock") : `\\\\.\\pipe\\atag-bootstrap-${randomBytes(16).toString("hex")}`;
  let bytes = JSON.stringify({ ...payload, env: Object.entries(payload.env) });
  const roles = new Set(process.platform === "win32" ? ["owner", "runner"] : ["runner"]);
  const sockets = new Set<Socket>();
  let stopped = false, closing = false;
  const removeDirectory = () => { if (directory) { try { rmdirSync(directory); } catch { /* already closed */ } } };
  const closeListener = () => {
    if (closing || !server.listening) return;
    closing = true; server.close(removeDirectory);
  };
  const cleanup = () => {
    stopped = true; bytes = "";
    for (const socket of sockets) socket.destroy();
    closeListener();
  };
  const server = createServer(socket => {
    sockets.add(socket); socket.once("close", () => sockets.delete(socket)); socket.on("error", () => {});
    socket.setTimeout(15_000, () => socket.destroy());
    let request = "";
    socket.on("data", chunk => {
      if (stopped) { socket.destroy(); return; }
      request += chunk.toString("utf8");
      if (request.length > 100) { socket.destroy(); return; }
      if (!request.endsWith("\n")) return;
      const [provided, role] = request.trim().split(":");
      if (provided !== token || !role || !roles.delete(role)) { socket.destroy(); return; }
      socket.removeAllListeners("data");
      socket.end(bytes, () => {
        if (!roles.size) { bytes = ""; stopped = true; closeListener(); }
      });
    });
  });
  server.maxConnections = 4;
  server.on("error", () => { cleanup(); removeDirectory(); });
  try {
    server.listen(path, () => {
      if (directory) chmodSync(path, 0o600);
      if (stopped) closeListener();
    });
  } catch (error) { cleanup(); removeDirectory(); throw error; }
  server.unref();
  // The runner owns startup duration. A cold native helper can legitimately
  // take longer than an independent timer; close/error/cancellation clean up.
  return { path, token, cleanup };
}
export function readToolRunnerPayload(path: string, token: string, role: "owner" | "runner" = "runner"): Promise<ToolRunnerPayload> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path); let body = "";
    socket.setEncoding("utf8");
    socket.setTimeout(15_000, () => socket.destroy(new Error("Tool bootstrap channel unavailable")));
    socket.on("connect", () => socket.write(`${token}:${role}\n`));
    socket.on("data", bytes => { body += bytes; }); socket.on("error", reject);
    socket.on("end", () => {
      try { const payload = JSON.parse(body); payload.env = Object.fromEntries(payload.env); resolve(payload); }
      catch (error) { reject(error); }
    });
  });
}
