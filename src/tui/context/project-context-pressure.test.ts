import { describe, expect, it } from "vitest";
import { buildPrompt } from "../../prompt/build-prompt.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { applySessionProject } from "../../session/session-project.js";
import { contextUsageFromPrompt } from "../../session/context-usage.js";
import { createInitialTuiState } from "../tui-state.js";
import { fakeSession } from "../test-fixtures.js";
import { selectContextUsage } from "./select-context-usage.js";

describe("cloud project context pressure", () => {
  it("shows the compaction pressure while counting project instructions in a separate row", () => {
    const session = createEmptySessionState({ id: "project-pressure", workingDir: "/fixture" });
    applySessionProject(session, { name: "large project", instructions: "policy ".repeat(12_000) });
    const prompt = buildPrompt({
      session, toolDescriptors: [], skillCatalog: [], contextWindow: 32_768,
      completionMaxTokens: 2048,
      capabilities: { platform: "linux", arch: "x64", workingDir: "/fixture", browserChannel: "chrome", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
      modelMode: { mode: "cloud", source: "provider", providerId: "remote", modelId: "fixture" },
    });
    const usage = contextUsageFromPrompt(prompt);
    const state = { ...createInitialTuiState(fakeSession()), contextUsage: usage };
    const view = selectContextUsage(state)!;
    const pressure = prompt.compactionBudget!.activeTokens / prompt.compactionBudget!.cap;
    // The TUI rounds to a whole percent, as on main.
    expect(Math.abs(view.conversationPercent! / 100 - pressure)).toBeLessThanOrEqual(0.005);
    expect(usage.conversationTokens).toBe(prompt.compactionBudget!.activeTokens);
    expect(usage.sections).toContainEqual({ label: "conversation", tokens: prompt.tokens.conversation });
    expect(usage.sections).toContainEqual({ label: "project instructions", tokens: prompt.tokens.project });
  });
});
