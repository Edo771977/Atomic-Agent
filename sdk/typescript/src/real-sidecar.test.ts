import http from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { AtomicAgent, AtomicAgentError, SidecarConnection } from "../dist/index.js";
import { USER_CONFIG_DEFAULTS } from "../../../dist/config/config-schema.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const binary = join(root, "dist/sidecar/main.js");
const users = (r: { events: Array<{ type: string; payload: unknown }> }) => r.events
  .filter(e => e.type === "user_message").map(e => (e.payload as { text: string }).text);

it("R1 omits implicit owner/launch credentials from the actual sidecar without changing the parent", async () => {
  const reserved = (key: string) => ["ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_TOKEN"].includes(key.toUpperCase());
  const parentSecrets = Object.entries(process.env).filter(([key]) => reserved(key));
  const marker = Object.entries(process.env).filter(([key]) => key.toUpperCase() === "ATOMIC_AGENT_TOOL_CHILD");
  const tempParent = resolve(tmpdir());
  const fixture = mkdtempSync(join(tempParent, "sdk-launch-env-"));
  const state = join(fixture, "state"); mkdirSync(state);
  const output = join(fixture, "observation.json"); const egress = join(fixture, "egress.ndjson"); writeFileSync(egress, "");
  const config = structuredClone(USER_CONFIG_DEFAULTS); config.network.offline = true;
  writeFileSync(join(state, "config.json"), JSON.stringify(config), { mode: 0o600 });
  let connection: SidecarConnection | undefined;
  try {
    for (const key of Object.keys(process.env)) if (reserved(key)) delete process.env[key];
    for (const key of ["ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_TOKEN", "atomic_agent_api_key", "atomic_agent_token", "Atomic_Agent_Api_Key", "Atomic_Agent_Token"]) {
      process.env[key] = "inert-parent-review-sentinel";
    }
    const basics = new Set(["PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "COMSPEC", "PATHEXT", "ATOMIC_AGENT_TOOL_CHILD", "ATOMIC_AGENT_API_KEY", "ATOMIC_AGENT_TOKEN"]);
    const env: Record<string, string | undefined> = Object.fromEntries(Object.keys(process.env)
      .filter(key => !basics.has(key.toUpperCase())).map(key => [key, undefined]));
    Object.assign(env, { ATOMIC_AGENT_STATE_DIR: state, ATOMIC_AGENT_OFFLINE: "1", ATOMIC_AGENT_BROWSER_ENABLED: "false", W401_ENV_OBSERVATION_OUTPUT: output,
      ATOMIC_AGENT_NET_INTERCEPT_LOG: egress, NODE_OPTIONS: `--import=${pathToFileURL(join(root, "sdk/typescript/test/env-observer.mjs")).href} --import=${pathToFileURL(join(root, "scripts/net-intercept-preload.mjs")).href}` });
    connection = new SidecarConnection({ binary, args: [], env });
    await expect(connection.request("ping", {})).resolves.toMatchObject({ ok: true });
    await connection.request("shutdown", {}); await connection.close(3000);
    expect(JSON.parse(readFileSync(output, "utf8"))).toEqual({ ownerPresent: false, launchPresent: false, toolChildPresent: false });
    expect(Object.keys(process.env).some(key => reserved(key))).toBe(true);
    expect(Object.entries(process.env).filter(([key]) => key.toUpperCase() === "ATOMIC_AGENT_TOOL_CHILD")).toEqual(marker);
    expect(readFileSync(egress, "utf8")).toBe("");
  } finally {
    await connection?.close(1000).catch(() => {});
    for (const key of Object.keys(process.env)) if (reserved(key)) delete process.env[key];
    for (const [key, value] of parentSecrets) process.env[key] = value;
    if (dirname(fixture) !== tempParent) throw new Error("Unexpected environment fixture directory");
    rmSync(fixture, { recursive: true, force: true });
  }
}, 30_000);

it("drives the actual compiled sidecar offline: ownership, approval, cancel, replacement and closed errors", async () => {
  expect(existsSync(binary), "Build root and SDK before the process test; CI builds once before Vitest").toBe(true);
  const parent = resolve(tmpdir());
  const fixture = mkdtempSync(join(parent, "sdk-real-sidecar-"));
  const state = join(fixture, "state"); const workspace = join(fixture, "workspace");
  mkdirSync(state); mkdirSync(workspace);
  const egress = join(fixture, "egress.ndjson"); writeFileSync(egress, "");
  const scripted: string[] = [];
  let holdNext = false; let held = 0; let aborted = 0;
  const server = http.createServer(async (req, res) => {
    const json = (body: unknown) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.url === "/health") return json({ status: "ok" });
    if (req.url === "/props") return json({ model_path: "smoke-plain.gguf", default_generation_settings: { n_ctx: 32768 } });
    if (req.url !== "/completion" || req.method !== "POST") { res.writeHead(404); res.end(); return; }
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 1024 * 1024) { res.destroy(); return; } }
    const body = JSON.parse(raw) as { prompt: string; stream?: boolean };
    const auxiliary = body.prompt.startsWith("Name this work session.");
    if (!auxiliary && holdNext) {
      holdNext = false; held++;
      res.once("close", () => { if (!res.writableEnded) aborted++; });
      return;
    }
    const content = auxiliary ? "Fixture" : scripted.shift() ?? JSON.stringify([{ tool: "reply", args: { text: "fixture" } }]);
    const payload = { content, stop: true, truncated: false, tokens_cached: 0, slot_id: 0,
      model: "smoke-plain", timings: { prompt_ms: 1, predicted_ms: 1, prompt_n: 100, predicted_n: 15 } };
    if (!body.stream) return json(payload);
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(`data: ${JSON.stringify(payload)}\n\ndata: [DONE]\n\n`);
  });
  let agent: AtomicAgent | undefined;
  let low: SidecarConnection | undefined;
  try {
    await new Promise<void>((yes, no) => { server.once("error", no); server.listen(0, "127.0.0.1", yes); });
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Missing fixture listener");
    const config = structuredClone(USER_CONFIG_DEFAULTS);
    config.localModels.url = `http://127.0.0.1:${address.port}`; config.localModels.mode = "external";
    config.agent.approvalLevel = 1; config.network = { ...config.network, offline: true };
    for (const feature of Object.values(config.memory)) if (feature && typeof feature === "object" && "enabled" in feature) feature.enabled = false;
    writeFileSync(join(state, "config.json"), JSON.stringify(config), { mode: 0o600 });
    // Keep OS basics and the inherited marker; remove all other inherited
    // settings/credentials for this synthetic child. No marker override exists.
    const basics = new Set(["PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "COMSPEC", "PATHEXT", "ATOMIC_AGENT_TOOL_CHILD"]);
    const env: Record<string, string | undefined> = Object.fromEntries(Object.keys(process.env)
      .filter(key => !basics.has(key.toUpperCase())).map(key => [key, undefined]));
    Object.assign(env, { ATOMIC_AGENT_STATE_DIR: state, ATOMIC_AGENT_OFFLINE: "1", ATOMIC_AGENT_BROWSER_ENABLED: "false",
      ATOMIC_AGENT_GRAMMARS_DIR: join(root, "grammars"), ATOMIC_AGENT_LLAMA_COMPLETION_RETRIES: "0", ATOMIC_AGENT_LLAMA_HEALTH_RETRIES: "0",
      NODE_OPTIONS: `--import=${pathToFileURL(join(root, "scripts/net-intercept-preload.mjs")).href}`, ATOMIC_AGENT_NET_INTERCEPT_LOG: egress });
    low = new SidecarConnection({ binary, args: [], cwd: workspace, env });
    const closedError = await low.request("get_session", { sessionId: "private-fixture-token/path" }).catch(e => e);
    expect(closedError).toBeInstanceOf(AtomicAgentError);
    expect(closedError).toMatchObject({ code: "invalid_params", message: "Invalid request parameters." });
    await low.request("shutdown", {}); await low.close(3000);
    const approval = vi.fn(async () => false);
    agent = new AtomicAgent({ binary, cwd: workspace, env, onApprovalRequest: approval, limits: { requestTimeoutMs: 20_000 } });
    expect(await agent.ping()).toMatchObject({ ok: true, stateDir: state });
    const thread = await agent.startThread({ workingDir: workspace });
    const [one, two] = await Promise.all([thread.run("first"), thread.run("second")]);
    expect(users(one)).toEqual(["first"]); expect(users(two)).toEqual(["second"]);
    scripted.push(JSON.stringify([{ tool: "os.fs.write", args: { path: "denied.txt", content: "fixture", mode: "replace" } }]));
    await thread.run("request a write");
    expect(approval).toHaveBeenCalledOnce(); expect(existsSync(join(workspace, "denied.txt"))).toBe(false);
    holdNext = true;
    const first = thread.run("held");
    await vi.waitFor(() => expect(held).toBe(1), { timeout: 10_000 });
    const stop = new AbortController();
    const queued = thread.run("queued", { signal: stop.signal });
    const result = queued.catch(e => e); stop.abort();
    expect(await result).toMatchObject({ name: "AbortError" });
    expect(aborted).toBe(0);
    await thread.cancel(); expect((await first).reason).toBe("cancelled");
    await vi.waitFor(() => expect(aborted).toBe(1));
    expect(users(await thread.run("after cancel"))).toEqual(["after cancel"]);
    const next = await agent.startThread({ workingDir: workspace });
    await expect(thread.run("stale")).rejects.toMatchObject({ code: "thread_replaced" });
    expect(users(await next.run("replacement"))).toEqual(["replacement"]);
    await agent.close(3000);
    await expect(agent.ping()).rejects.toBeInstanceOf(Error);
    expect(readFileSync(egress, "utf8")).toBe("");
  } finally {
    await agent?.close(1000).catch(() => {}); await low?.close(1000).catch(() => {});
    server.closeAllConnections(); await new Promise<void>(yes => server.close(() => yes()));
    if (dirname(fixture) !== parent) throw new Error("Unexpected fixture directory");
    rmSync(fixture, { recursive: true, force: true });
  }
}, 60_000);
