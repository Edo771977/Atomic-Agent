import { describe, expect, it } from "vitest";
import { buildPrompt } from "../prompt/build-prompt.js";
import { createEmptySessionState } from "./session-state.js";
import { applySessionProject } from "./session-project.js";
import { contextUsageFromPrompt } from "./context-usage.js";

function prompt(mode: "local" | "cloud", privacy = "ordinary") {
  const session = createEmptySessionState({ id: `reserve-${mode}-${privacy}`, workingDir: "/fixture",
    ...(privacy === "incognito" ? { incognito: { since: 1, owner: "{}" } } : {}),
    ...(privacy === "hidden" ? { metadata: { internal: true } } : {}),
  });
  applySessionProject(session, { name: "RESERVE_PROJECT_NAME", instructions: "RESERVE_PROJECT_BODY" });
  return buildPrompt({ session, toolDescriptors: [], skillCatalog: [],
    systemPersona: "RESERVE_PRIVATE_PROMPT",
    modelMode: { mode, source: "provider", providerId: "fixture", modelId: "fixture" },
    contextWindow: 32_768, profileWindowApplies: false,
    capabilities: { platform: "win32", arch: "x64", workingDir: "/fixture", browserChannel: "chrome", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
  });
}

describe("reply reserve readout / W14.1b", () => {
  it.each(["local", "cloud"] as const)("carries the actual %s budget without changing counts, bytes or privacy", mode => {
    for (const privacy of ["ordinary", "incognito", "hidden"]) {
      const built = prompt(mode, privacy);
      const before = structuredClone(built);
      const prefix = Buffer.from(built.stablePrefix);
      const usage = contextUsageFromPrompt(built);
      expect(usage).toHaveProperty("replyReserve", built.replyReserve ?? built.contextBudget?.replyReserve);
      expect(usage.tokens).toBe(built.tokens.total);
      expect(usage.sections).toContainEqual({ label: "project instructions", tokens: built.tokens.project });
      expect(usage.conversationTokens).toBe(mode === "cloud" ? built.compactionBudget!.activeTokens : built.tokens.conversation);
      expect(usage.conversationCap).toBe(mode === "cloud" ? built.compactionBudget!.cap : built.conversationCapEffective);
      expect(JSON.stringify(usage)).not.toMatch(/RESERVE_PROJECT_|RESERVE_PRIVATE_/);
      expect(Buffer.from(built.stablePrefix)).toEqual(prefix);
      expect(built).toEqual(before);
    }
  });

  it.each(["local", "cloud"] as const)("keeps a zero reserve for %s", mode => {
    const built = prompt(mode);
    if (mode === "local") built.replyReserve = 0;
    else built.contextBudget = { window: 32_768, replyReserve: 0 };
    expect(contextUsageFromPrompt(built)).toHaveProperty("replyReserve", 0);
  });

  it.each([NaN, Infinity, -Infinity, -1])("omits invalid reserves %s on both paths (W2.5/INT)", reserve => {
    for (const mode of ["local", "cloud"] as const) {
      const built = prompt(mode);
      if (mode === "local") built.replyReserve = reserve;
      else built.contextBudget = { window: 32_768, replyReserve: reserve };
      expect(contextUsageFromPrompt(built)).not.toHaveProperty("replyReserve");
    }
  });
});
