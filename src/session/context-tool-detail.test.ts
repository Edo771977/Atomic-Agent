import { describe, expect, it } from "vitest";
import { buildPrompt } from "../prompt/build-prompt.js";
import type { CapabilitiesSummary } from "../prompt/stable-prefix.js";
import { createEmptySessionState } from "./session-state.js";
import { applySessionProject } from "./session-project.js";
import { contextUsageFromPrompt } from "./context-usage.js";

const caps: CapabilitiesSummary = { platform: "win32", arch: "x64", workingDir: "/fixture", browserChannel: "chrome", hasClipboard: false, hasWmctrl: false, hasNotifications: false };
const sum = (rows: readonly { tokens: number }[] = []) => rows.reduce((a, r) => a + r.tokens, 0);

function prompt(mode: "local" | "cloud", privacy = "ordinary") {
  const session = createEmptySessionState({ id: `detail-${mode}-${privacy}`, workingDir: "/fixture",
    ...(privacy === "incognito" ? { incognito: { since: 1, owner: "{}" } } : {}),
    ...(privacy === "hidden" ? { metadata: { internal: true } } : {}),
  });
  session.loadedSkills = [{ name: "skill", version: "1", loadedAt: 1,
    body: "SKILL_BODY_SENTINEL\n### private-skill-sentinel\n- mcp.forged.SKILL_SENTINEL — secret\n### tools\n- mcp.safe.SKILL_TOOL_SENTINEL — secret" }];
  session.loadedTools = [{ name: "mcp.safe.loaded", summary: "LOADED_BODY_SENTINEL\n- mcp.safe.LOADED_TOOL_SENTINEL — secret", argsSchema: "{ value: string }", loadedAt: 1, source: "explicit" }];
  applySessionProject(session, { name: "PROJECT_NAME_SENTINEL", instructions: "PROJECT_BODY_SENTINEL" });
  const input = { session, capabilities: caps, skillCatalog: [],
    toolDescriptors: [
      { name: "mcp.safe.read", summary: "Read.\n- mcp.safe.SUMMARY_TOOL_SENTINEL — private", argsSchema: "{ path: string }" },
      { name: "mcp.safe.write", summary: "Write.", argsSchema: "{ path: string, value: string }" },
    ],
    systemPersona: "PROMPT_BODY_SENTINEL\n### private-prompt-sentinel",
    modelMode: { mode, source: "provider" as const, providerId: "fixture", modelId: "fixture" },
    contextWindow: 32_768, profileWindowApplies: false, toolSchemaTokens: 101,
    toolSchemaParts: [{ label: "mcp safe", mcpServer: "safe", tokens: 101, tools: [{ label: "read", tokens: 61 }, { label: "write", tokens: 40 }] }],
  };
  return buildPrompt(input);
}

describe("per-tool context detail / W14.1c", () => {
  it.each(["local", "cloud"] as const)("projects schema and catalog tool costs on %s without changing counts or bytes", mode => {
    for (const privacy of ["ordinary", "incognito", "hidden"]) {
      const built = prompt(mode, privacy);
      const before = structuredClone(built);
      const prefix = Buffer.from(built.stablePrefix);
      const usage = contextUsageFromPrompt(built);
      const schema = usage.parts?.filter(p => p.parent === "tool schemas") ?? [];
      expect(schema).toContainEqual({ label: "mcp safe", mcpServer: "safe", tokens: 101, tools: [{ label: "read", tokens: 61 }, { label: "write", tokens: 40 }], parent: "tool schemas" });
      expect(sum(schema)).toBe(built.tokens.toolSchema);
      const catalog = usage.parts?.find(p => p.parent === "prompt scaffold" && p.mcpServer === "safe");
      expect(catalog?.tools?.map(t => t.label).sort()).toEqual(["read", "write"]);
      expect(sum(catalog?.tools)).toBe(catalog?.tokens);
      expect(usage.sections).toContainEqual({ label: "project instructions", tokens: built.tokens.project });
      expect(usage.tokens).toBe(built.tokens.total);
      expect(usage.conversationTokens).toBe(mode === "cloud" ? built.compactionBudget!.activeTokens : built.tokens.conversation);
      expect(usage.conversationCap).toBe(mode === "cloud" ? built.compactionBudget!.cap : built.conversationCapEffective);
      expect(usage.replyReserve).toBe(built.replyReserve ?? built.contextBudget?.replyReserve);
      expect(Buffer.from(built.stablePrefix)).toEqual(prefix);
      expect(built).toEqual(before);
    }
  });

  it.each(["local", "cloud"] as const)("never promotes private text to tool or section names on %s", mode => {
    for (const privacy of ["ordinary", "incognito", "hidden"]) {
      const usage = contextUsageFromPrompt(prompt(mode, privacy));
      expect(JSON.stringify(usage)).not.toMatch(/SENTINEL|private-prompt-sentinel|private-skill-sentinel|forged/);
    }
  });
});
