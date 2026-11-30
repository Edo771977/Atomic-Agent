import { randomBytes } from "node:crypto";
import { chmodSync } from "node:fs";
import { createServer, request } from "node:http";
import { join } from "node:path";
import type { ToolExecutionContext } from "../approval/tool-execution-context.js";
import { ensureToolRunnerDir, findToolRunner, type ToolRunnerRecord } from "../sandbox/tool-runner-registry.js";
import { readProcessTable } from "../sandbox/tool-process-identity.js";
import { checkShellCommandGuard } from "../tools/os/shell-command-guard/index.js";
import { maskSecrets, knownSecretsFromEnv } from "../error-reporting/secret-detector.js";

export function isSensitiveCliOperation(argv: readonly string[]): boolean {
  return argv[0] === "import" || argv[0] === "secrets" ||
    argv[0] === "config" && ["set", "unset", "secrets"].includes(argv[1] ?? "");
}
/** Request-only HTTP over a local pipe/socket. It never accepts approval decisions. */
export function startToolConsentChannel(options: {
  executionId: string;
  context: ToolExecutionContext;
  stateDir: string;
  registryDirs?: readonly string[];
  verifyCaller?: (pid: number, startTime: string) => boolean;
}) {
  const dir = join(options.stateDir, "tool-runners");
  const endpoint = process.platform === "win32" ? `\\\\.\\pipe\\atag-consent-${randomBytes(16).toString("hex")}` : join(dir, `${options.executionId}.sock`);
  if (process.platform !== "win32") { ensureToolRunnerDir(dir); if (Buffer.byteLength(endpoint) > 100) throw new Error("State directory path is too long for the local consent socket"); }
  const used = new Set<string>();
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.context.signal.addEventListener("abort", abort, { once: true });
  if (options.context.signal.aborted) abort();
  const server = createServer(async (req, res) => {
    const answer = (approved: boolean) => { if (!res.destroyed) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ approved })); } };
    if (req.method !== "POST" || req.url !== "/request") { res.writeHead(404); res.end(); return; }
    let body = "";
    req.setEncoding("utf8");
    try {
      for await (const bytes of req) {
        body += bytes.toString("utf8");
        if (Buffer.byteLength(body) > 65536) { answer(false); req.destroy(); return; }
      }
      const data = JSON.parse(body) as { executionId: string; pid: number; startTime: string; argv: string[] };
      if (controller.signal.aborted || data.executionId !== options.executionId || !Number.isSafeInteger(data.pid) || typeof data.startTime !== "string" ||
          !Array.isArray(data.argv) || !data.argv.every(arg => typeof arg === "string") || !isSensitiveCliOperation(data.argv)) { answer(false); return; }
      const verify = options.verifyCaller ?? ((pid: number, startTime: string) => {
        const table = readProcessTable();
        return table.get(pid)?.startTime === startTime && findToolRunner({ pid, table, registryDirs: options.registryDirs })?.executionId === options.executionId;
      });
      if (!verify(data.pid, data.startTime)) { answer(false); return; }
      const key = `${data.pid}:${data.startTime}`;
      if (used.has(key)) { answer(false); return; }
      used.add(key);
      if (options.context.explicitCredits > 0) { options.context.explicitCredits--; answer(true); return; }
      const verdict = checkShellCommandGuard({ cmd: "atag", rawArgs: data.argv, cwd: options.context.workdir });
      const known = knownSecretsFromEnv();
      const masked = (s: string) => maskSecrets(s, known);
      const decision = await options.context.approvals.request({
        sessionId: options.context.sessionId, tool: options.context.tool, category: "shell_dangerous",
        reason: masked(`${verdict.action === "approval_required" ? verdict.reason : "change agent configuration or credentials"} in ${options.context.workdir}`),
        preview: masked(["atag", ...data.argv.map(word => JSON.stringify(word))].join(" ")),
        workdir: options.context.workdir, affectedResources: [options.context.workdir],
      }, { requireExplicitDecision: true, signal: controller.signal });
      answer(decision.approved && decision.automatic !== true);
    } catch { answer(false); }
  });
  server.maxConnections = 16;
  server.requestTimeout = 30_000;
  server.unref();
  const ready = new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(endpoint, () => {
      if (process.platform !== "win32") chmodSync(endpoint, 0o600);
      resolve();
    });
  });
  // Spawn is synchronous; the runner's later request sees startup failure as refusal.
  void ready.catch(() => {});
  return { endpoint, ready, close() { abort(); options.context.signal.removeEventListener("abort", abort); server.close(); server.closeAllConnections(); } };
}
export async function requestToolConsent(record: ToolRunnerRecord, argv: readonly string[], options: { startTime?: string; timeoutMs?: number } = {}): Promise<boolean> {
  if (!record.endpoint) return false;
  let startTime: string | undefined;
  try { startTime = options.startTime ?? readProcessTable().get(process.pid)?.startTime; } catch { return false; }
  if (!startTime) return false;
  return new Promise(resolve => {
    const req = request({ socketPath: record.endpoint, path: "/request", method: "POST", agent: false }, res => {
      let body = "";
      res.on("data", bytes => { body += bytes; if (body.length > 1024) req.destroy(); });
      res.on("end", () => { try { resolve(res.statusCode === 200 && JSON.parse(body).approved === true); } catch { resolve(false); } });
      res.on("error", () => resolve(false));
    });
    req.setTimeout(options.timeoutMs ?? 120_000, () => { req.destroy(); resolve(false); });
    req.on("error", () => resolve(false));
    req.end(JSON.stringify({ executionId: record.executionId, pid: process.pid, startTime, argv }));
  });
}
