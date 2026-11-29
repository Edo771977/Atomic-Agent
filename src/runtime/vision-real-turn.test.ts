import { createServer, type Server } from "node:http";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USER_CONFIG_DEFAULTS, getUserConfigPath, resetConfigCache, writeUserConfigFileSync } from "../config/index.js";
import { FakeBrowserBackend } from "../http/test-harness.js";
import * as images from "../tools/vision/load-image.js";
import { createAgentRuntime } from "./bootstrap.js";

describe("vision through a real runTurn and HTTP transport", () => {
  let root: string;
  let server: Server;
  let runtime: Awaited<ReturnType<typeof createAgentRuntime>> | undefined;
  const traffic: Array<{ model?: string; messages?: Array<{ role: string; content?: unknown }>; tools?: unknown[]; stream?: boolean }> = [];
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "vision-real-turn-"));
    mkdirSync(join(root, "work", ".atomic-agent", "skills"), { recursive: true });
    writeFileSync(join(root, "work", "shot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    process.env.ATOMIC_AGENT_STATE_DIR = join(root, "state");
    process.env.ATOMIC_AGENT_GRAMMARS_DIR = join(process.cwd(), "grammars");
    resetConfigCache(); traffic.length = 0;
    server = createServer(async (req, res) => {
      let body = ""; for await (const chunk of req) body += String(chunk);
      const parsed = JSON.parse(body) as typeof traffic[number]; traffic.push(parsed);
      const image = JSON.stringify(parsed.messages).includes("image_url");
      const answered = parsed.messages?.some(message => message.role === "tool");
      const call = { id: "vision-call", type: "function", function: { name: "vision__describe", arguments: JSON.stringify({ path: "shot.png", prompt: "Describe the image" }) } };
      const message = image ? { content: "a picture" } : parsed.tools?.length && !answered ? { content: null, tool_calls: [call] } : { content: "done" };
      if (parsed.stream) {
        const delta = "tool_calls" in message ? { tool_calls: [{ index: 0, ...call }] } : { content: message.content };
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" in message ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`);
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ model: parsed.model, choices: [{ message: { role: "assistant", ...message }, finish_reason: "tool_calls" in message ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
      }
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (!address || typeof address === "string") throw new Error("no server address");
    const originalFetch = globalThis.fetch;
    vi.stubGlobal("fetch", ((input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return url.hostname === "remote.invalid"
        ? originalFetch(`http://127.0.0.1:${address.port}${url.pathname}`, init)
        : Promise.resolve(new Response("{}", { status: 404 }));
    }) as typeof fetch);
    writeUserConfigFileSync(getUserConfigPath(join(root, "state")), {
      ...USER_CONFIG_DEFAULTS,
      analytics: { enabled: false, errorReports: false },
      vision: { ...USER_CONFIG_DEFAULTS.vision, autoDetect: false },
      llm: { activeTextProvider: "remote", activeEmbeddingProvider: "remote", toolTransport: "native_tools", providers: [{ id: "remote", kind: "openai-compatible", baseUrl: "https://remote.invalid", apiKey: "fixture", modelMode: "cloud", defaultChatModel: "vis-1", userModels: [{ id: "vis-1", kind: "chat", supportsVision: true }, { id: "vis-2", kind: "chat", supportsVision: true }, { id: "txt-1", kind: "chat", supportsVision: false }] }] },
    });
    resetConfigCache();
  });
  afterEach(async () => {
    await runtime?.shutdown(); runtime = undefined;
    server?.closeAllConnections(); await new Promise<void>(resolve => server?.close(() => resolve()));
    vi.restoreAllMocks(); vi.unstubAllGlobals(); resetConfigCache();
    delete process.env.ATOMIC_AGENT_STATE_DIR; delete process.env.ATOMIC_AGENT_GRAMMARS_DIR;
    rmSync(root, { recursive: true, force: true });
  });

  it.each([false, true])("keeps vis-2 on the image wire (streaming=%s)", async streaming => {
    runtime = await createAgentRuntime({ workingDir: join(root, "work"), approvalLevel: 5, overrides: { browserBackend: new FakeBrowserBackend(), disableStreaming: !streaming } });
    await runtime.runTurn(runtime.createSession(), "Inspect shot.png", { providerId: "remote", model: "vis-2" });
    const imageCalls = traffic.filter(body => JSON.stringify(body.messages).includes("image_url"));
    expect(traffic.filter(body => body.tools?.length).every(body => body.model === "vis-2")).toBe(true);
    expect(imageCalls.map(body => body.model)).toEqual(["vis-2"]);
  });

  it.each([false, true])("refuses txt-1 before reading the image (streaming=%s)", async streaming => {
    runtime = await createAgentRuntime({ workingDir: join(root, "work"), approvalLevel: 5, overrides: { browserBackend: new FakeBrowserBackend(), disableStreaming: !streaming } });
    const read = vi.spyOn(images, "loadImageFile");
    await runtime.runTurn(runtime.createSession(), "Inspect shot.png", { providerId: "remote", model: "txt-1" });
    expect(traffic.filter(body => body.tools?.length).every(body => body.model === "txt-1")).toBe(true);
    expect(read).not.toHaveBeenCalled();
    expect(traffic.filter(body => JSON.stringify(body.messages).includes("image_url"))).toEqual([]);
  });
});
