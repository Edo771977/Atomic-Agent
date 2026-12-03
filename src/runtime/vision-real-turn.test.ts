import { createServer, type Server } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USER_CONFIG_DEFAULTS, getUserConfigPath, resetConfigCache, writeUserConfigFileSync } from "../config/index.js";
import { FakeBrowserBackend } from "../http/test-harness.js";
import * as images from "../tools/vision/load-image.js";
import { createAgentRuntime } from "./bootstrap.js";
import { LLAMA3_PROPS } from "../llm/model-profile.fixtures.js";
import { DEFAULT_TOOL_DESCRIPTORS } from "../prompt/tool-descriptors.js";
import { descriptorsToOpenAiTools } from "../llm/provider/openai/openai-tool-call-adapter.js";
import { upsertLlmProvider, setActiveTextProviderInConfig } from "../config/llm-provider-commands.js";

describe("vision through a real runTurn and HTTP transport", () => {
  let root: string;
  let server: Server;
  let runtime: Awaited<ReturnType<typeof createAgentRuntime>> | undefined;
  const traffic: Array<{ model?: string; prompt?: string; messages?: Array<{ role: string; content?: unknown }>; tools?: unknown[]; stream?: boolean }> = [];
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "vision-real-turn-"));
    mkdirSync(join(root, "work", ".atomic-agent", "skills"), { recursive: true });
    writeFileSync(join(root, "work", "shot.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    process.env.ATOMIC_AGENT_STATE_DIR = join(root, "state");
    process.env.ATOMIC_AGENT_GRAMMARS_DIR = join(process.cwd(), "grammars");
    resetConfigCache(); traffic.length = 0;
    server = createServer(async (req, res) => {
      if (req.method !== "POST") {
        res.writeHead(req.url === "/props" || req.url === "/health" ? 200 : 404, { "content-type": "application/json" });
        res.end(JSON.stringify(req.url === "/props" ? LLAMA3_PROPS : { status: "ok" })); return;
      }
      let body = ""; for await (const chunk of req) body += String(chunk);
      const parsed = JSON.parse(body) as typeof traffic[number]; traffic.push(parsed);
      if (req.url === "/completion") {
        const first = traffic.filter(call => call.prompt !== undefined).length === 1;
        const content = JSON.stringify([first ? { tool: "vision.describe", args: { path: "shot.png", prompt: "person@example.test" } } : { tool: "reply", args: { text: "done" } }]);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ content, stop: true, model: "llama-3.1-8b-instruct", timings: { prompt_n: 10, predicted_n: 5 } })); return;
      }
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
      return url.hostname === "remote.invalid" || url.hostname === "192.0.2.2"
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

  it("masks real llama-server turn text and refuses public-host image bytes under Shield", async () => {
    const baseUrl = "http://192.0.2.2:9000";
    writeUserConfigFileSync(getUserConfigPath(join(root, "state")), {
      ...USER_CONFIG_DEFAULTS, analytics: { enabled: false, errorReports: false },
      privacy: { shield: { enabled: true } }, vision: { ...USER_CONFIG_DEFAULTS.vision, autoDetect: false },
      localModels: { ...USER_CONFIG_DEFAULTS.localModels, mode: "external", url: baseUrl },
      llm: { activeTextProvider: "local-llama", activeEmbeddingProvider: "local-llama", toolTransport: "grammar", providers: [{ id: "local-llama", kind: "llama-server", url: baseUrl }] },
    });
    resetConfigCache();
    runtime = await createAgentRuntime({ workingDir: join(root, "work"), approvalLevel: 5, overrides: { browserBackend: new FakeBrowserBackend(), disableStreaming: true } });
    const read = vi.spyOn(images, "loadImageFile");
    await runtime.runTurn(runtime.createSession(), "Inspect shot.png for person@example.test");
    const text = traffic.filter(body => body.prompt !== undefined);
    expect(text.length).toBeGreaterThanOrEqual(2);
    expect(text[0]!.prompt).toContain("[EMAIL_1]"); expect(text[0]!.prompt).not.toContain("person@example.test");
    expect(read).not.toHaveBeenCalled();
    expect(traffic.filter(body => JSON.stringify(body.messages ?? []).includes("image_url"))).toEqual([]);
  });

  it("a cloud turn pin supersedes saved Local without changing or leaking the configured route", async () => {
    const path = getUserConfigPath(join(root, "state"));
    const config = JSON.parse(readFileSync(path, "utf8"));
    config.llm.activeTextProvider = "embed"; config.llm.activeEmbeddingProvider = "embed";
    config.llm.runMode = { mode: "local" };
    config.llm.providers.push({ id: "embed", kind: "llama-server", url: "http://192.0.2.2:9000" });
    config.localModels.url = "http://192.0.2.2:9000";
    writeUserConfigFileSync(path, config); resetConfigCache();
    runtime = await createAgentRuntime({ workingDir: join(root, "work"), approvalLevel: 5, overrides: { browserBackend: new FakeBrowserBackend(), disableStreaming: true } });
    const read = vi.spyOn(images, "loadImageFile");
    await runtime.runTurn(runtime.createSession(), "Inspect shot.png", { providerId: "remote", model: "vis-1" });
    expect(traffic.filter(body => JSON.stringify(body.messages ?? []).includes("image_url"))).toHaveLength(1);
    expect(read).toHaveBeenCalledOnce();
    expect(JSON.parse(readFileSync(path, "utf8")).llm).toMatchObject({ activeTextProvider: "embed", runMode: { mode: "local" } });
    traffic.length = 0; read.mockClear();
    await runtime.runTurn(runtime.createSession(), "Inspect shot.png");
    expect(traffic.filter(body => JSON.stringify(body.messages ?? []).includes("image_url"))).toHaveLength(0);
    expect(read).not.toHaveBeenCalled();
  });

  for (const kind of ["openai-compatible", "llama-server"] as const) {
    it.each(["derived", "provider-local", "run-local", "model-pin", "shield", "shield-off", "upsert-default", "saved-default", "unloaded-off"] as const)(`${kind} on a public URL follows explicit posture (%s)`, async posture => {
      const url = "http://192.0.2.2:9000";
      const model = kind === "llama-server" ? "llama-3.1-8b-instruct" : "vis-1";
      writeUserConfigFileSync(getUserConfigPath(join(root, "state")), {
        ...USER_CONFIG_DEFAULTS, analytics: { enabled: false, errorReports: false },
        ...(posture === "saved-default" ? { version: 80 } : {}),
        privacy: { shield: { enabled: posture === "shield" || posture === "shield-off" || posture === "unloaded-off" } },
        vision: { ...USER_CONFIG_DEFAULTS.vision, autoDetect: false },
        localModels: { ...USER_CONFIG_DEFAULTS.localModels, mode: "external", url },
        llm: { activeTextProvider: posture === "run-local" && kind === "openai-compatible" ? "local-choice" : "fixture", activeEmbeddingProvider: "fixture", toolTransport: kind === "llama-server" ? "grammar" : "native_tools",
          ...(posture === "run-local" ? { runMode: { mode: "local" } } : {}),
          providers: [{ id: "fixture", kind, ...(kind === "llama-server" ? { url } : { baseUrl: url }), defaultChatModel: model,
            userModels: [{ id: model, kind: "chat", supportsVision: true }],
            ...(posture === "provider-local" || posture === "saved-default" ? { modelMode: "local" } : {}),
            ...(posture === "model-pin" ? { modelModes: { [model]: "local" } } : {}),
            ...(posture === "shield-off" ? { privacy: { shield: "off" } } : {}),
          }, ...(posture === "run-local" && kind === "openai-compatible" ? [{ id: "local-choice", kind: "llama-server", url: "http://127.0.0.1:9931" }] : [])] },
      });
      resetConfigCache();
      if (posture === "saved-default") {
        const path = getUserConfigPath(join(root, "state"));
        writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), version: 80 }));
      }
      if (posture === "upsert-default") {
        upsertLlmProvider({ id: "added", kind, ...(kind === "llama-server" ? { url } : { baseUrl: url }), defaultChatModel: model,
          userModels: [{ id: model, kind: "chat", supportsVision: true }] });
        setActiveTextProviderInConfig("added");
      }
      if (posture === "run-local" && kind === "openai-compatible") {
        // A saved Local choice is superseded by a manual active-provider switch.
        setActiveTextProviderInConfig("fixture");
      }
      runtime = await createAgentRuntime({ workingDir: join(root, "work"), approvalLevel: 5, overrides: { browserBackend: new FakeBrowserBackend(), disableStreaming: true } });
      if (posture === "unloaded-off") {
        const path = getUserConfigPath(join(root, "state"));
        const current = JSON.parse(readFileSync(path, "utf8"));
        current.llm.providers[0].privacy = { shield: "off" };
        writeUserConfigFileSync(path, current); resetConfigCache();
        // No provider reload: the loaded text provider still has auto Shield.
      }
      const read = vi.spyOn(images, "loadImageFile");
      if (kind === "llama-server" && posture === "model-pin") {
        await expect(runtime.runTurn(runtime.createSession(), "Inspect shot.png", { providerId: "fixture", model })).rejects.toThrow(/cloud providers only/);
        expect(read).not.toHaveBeenCalled(); return;
      }
      await runtime.runTurn(runtime.createSession(), "Inspect shot.png for person@example.test", posture === "model-pin" ? { providerId: "fixture", model } : {});
      expect(traffic.filter(body => body.prompt !== undefined || body.tools?.length).length).toBeGreaterThan(0);
      const imageCalls = traffic.filter(body => JSON.stringify(body.messages ?? []).includes("image_url"));
      const admitted = (posture === "run-local" && kind === "openai-compatible") || posture === "derived" || posture === "shield-off" || posture === "upsert-default" || posture === "saved-default";
      expect(imageCalls).toHaveLength(admitted ? 1 : 0);
      expect(read).toHaveBeenCalledTimes(admitted ? 1 : 0);
      if (posture === "unloaded-off") {
        const textCall = traffic.find(body => body.prompt !== undefined || body.tools?.length)!;
        expect(JSON.stringify(textCall)).toContain("[EMAIL_1]");
        expect(JSON.stringify(textCall)).not.toContain("person@example.test");
      }
      if (posture === "shield-off") {
        const textCall = traffic.find(body => body.prompt !== undefined || body.tools?.length)!;
        expect(JSON.stringify(textCall)).toContain("person@example.test");
      }
    });
  }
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
    const imageCalls = traffic.filter(body => JSON.stringify(body.messages ?? []).includes("image_url"));
    expect(traffic.filter(body => body.tools?.length).every(body => body.model === "vis-2")).toBe(true);
    expect(imageCalls.map(body => body.model)).toEqual(["vis-2"]);
    // Check the whole wire payload for an ordinary turn against today's
    // registered catalog. Only a turn with an attested task owns these tools.
    const boardTools = new Set(["tasks.block", "tasks.comment", "tasks.request_review"]);
    expect(runtime.toolDescriptors.filter(tool => boardTools.has(tool.name)).map(tool => tool.name).sort())
      .toEqual([...boardTools]);
    const textCalls = traffic.filter(body => body.tools?.length);
    expect(textCalls.length).toBeGreaterThan(0);
    const expectedTools = descriptorsToOpenAiTools(runtime.toolDescriptors.filter(tool => !boardTools.has(tool.name)));
    for (const body of textCalls) expect(JSON.stringify(body.tools)).toBe(JSON.stringify(expectedTools));
    expect(expectedTools.filter(tool => (tool.function as { name?: string }).name === "research__deep"))
      .toMatchObject([{ function: { parameters: {
        required: ["question", "sourceUrls", "model", "budgetUsd"],
        properties: { maxMinutes: { type: "integer", minimum: 1, maximum: 2 }, judgeContradictions: { type: "boolean" } },
        additionalProperties: false,
      } } }]);
    const pptx = DEFAULT_TOOL_DESCRIPTORS.find(tool => tool.name === "os.fs.write_pptx")!;
    const wirePptx = expectedTools.find(tool => (tool.function as { name?: string }).name === "os__fs__write_pptx")!;
    expect(wirePptx.function).toMatchObject({ description: `${pptx.summary}\nArgs: ${pptx.argsSchema}`, parameters: {
      properties: { slides: { items: { properties: { layout: {
        type: "string", enum: [
          "title", "bullets", "two-column", "quote", "big-number", "image-full", "chart",
          "section", "comparison", "timeline", "table",
        ],
      } } } } },
    } });
  });

  it.each([false, true])("refuses txt-1 before reading the image (streaming=%s)", async streaming => {
    runtime = await createAgentRuntime({ workingDir: join(root, "work"), approvalLevel: 5, overrides: { browserBackend: new FakeBrowserBackend(), disableStreaming: !streaming } });
    const read = vi.spyOn(images, "loadImageFile");
    await runtime.runTurn(runtime.createSession(), "Inspect shot.png", { providerId: "remote", model: "txt-1" });
    expect(traffic.filter(body => body.tools?.length).every(body => body.model === "txt-1")).toBe(true);
    expect(read).not.toHaveBeenCalled();
    expect(traffic.filter(body => JSON.stringify(body.messages ?? []).includes("image_url"))).toEqual([]);
  });
});
