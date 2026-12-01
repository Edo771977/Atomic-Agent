import { afterEach, expect, it, vi } from "vitest";
import { buildPrompt } from "../prompt/build-prompt.js";
import type { BuildPromptInput } from "../prompt/build-prompt-types.js";
import { createEmptySessionState } from "../session/session-state.js";
import { ROUTE_SCOPES } from "./http-scopes.js";
import { startTestHarness, type Harness } from "./test-harness.js";

let harness: Harness | null = null;
afterEach(async () => { vi.restoreAllMocks(); await harness?.cleanup(); harness = null; });

it("serves per-tool measures without skill text or MCP keys, env, headers and argv", async () => {
  harness = await startTestHarness({ mcpServers: [
    { name: "safe", enabled: false, env: { API_KEY: "ENV_KEY_SENTINEL" }, transport: { kind: "stdio", command: "COMMAND_SENTINEL", args: ["ARG_SENTINEL"] } },
    { name: "remote", enabled: false, transport: { kind: "streamable_http", url: "https://invalid.example/mcp", headers: { authorization: "HEADER_KEY_SENTINEL" } } },
  ] });
  expect(JSON.stringify(harness.runtime.config.mcp.servers)).toMatch(/ENV_KEY_SENTINEL/);
  const session = createEmptySessionState({ id: "detail-fixture", workingDir: "/fixture" });
  session.loadedSkills = [{ name: "skill", version: "1", body: "SKILL_TEXT_SENTINEL\n### private-skill-sentinel", loadedAt: 1 }];
  const input: BuildPromptInput = { session, capabilities: { platform: "win32", arch: "x64", workingDir: "/fixture", browserChannel: "chrome", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
    systemPersona: "HIDDEN_PROMPT_SENTINEL", skillCatalog: [],
    toolDescriptors: [{ name: "mcp.safe.read", summary: "TOOL_BODY_SENTINEL", argsSchema: "{ path: string }" }],
    toolSchemaTokens: 99,
    toolSchemaParts: [{ label: "mcp safe", mcpServer: "safe", tokens: 99, tools: [{ label: "read", tokens: 99 }] }],
  };
  const built = buildPrompt(input);
  expect(built.text).toContain("SKILL_TEXT_SENTINEL");
  const before = structuredClone(built);
  vi.spyOn(harness.runtime, "previewPrompt").mockReturnValue(built);
  const response = await fetch(harness.baseUrl + "/api/context-preview", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const text = await response.text();
  expect(response.status).toBe(200);
  const result = JSON.parse(text);
  expect(result.usage.parts).toContainEqual({ ...input.toolSchemaParts![0], parent: "tool schemas" });
  expect(text).not.toMatch(/SENTINEL|private-skill-sentinel/);
  expect(ROUTE_SCOPES["POST /api/context-preview"]).toBe("chat");
  expect(built).toEqual(before);
  expect(Buffer.from(built.stablePrefix)).toEqual(Buffer.from(before.stablePrefix));
});
