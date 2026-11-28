import { render } from "ink-testing-library";
import { Box } from "ink";
import { describe, expect, it } from "vitest";
import { getConfig } from "../../config/index.js";
import { buildPrompt } from "../../prompt/build-prompt.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { contextUsageFromPrompt } from "../../session/context-usage.js";
import { createInitialTuiState } from "../tui-state.js";
import { dispatchSlashCommand } from "../commands/slash-command-handler.js";
import { selectContextUsage } from "./select-context-usage.js";
import { ContextPanel } from "./context-panel.js";
import { fakeSession } from "../test-fixtures.js";

describe("/context privacy (W14.1)", () => {
  it.each(["ordinary", "incognito", "hidden"])("shows only measurements for an authorized %s chat and preserves prefix bytes", async (kind) => {
    const server = {
      name: "fixture", enabled: true,
      env: { API_KEY: "W14_ENV_SECRET" },
      transport: { kind: "stdio" as const, command: "node", args: ["W14_ARG_SECRET"] },
    };
    const remote = { name: "remote", enabled: true,
      transport: { kind: "streamable_http" as const, url: "https://example.test", headers: { Authorization: "W14_HEADER_SECRET" } } };
    const config = structuredClone(getConfig());
    config.mcp.servers = [server, remote];
    const session = createEmptySessionState({ id: "context-private", workingDir: "/work",
      ...(kind === "incognito" ? { incognito: { since: 1, owner: "{}" } } : {}),
      ...(kind === "hidden" ? { metadata: { internal: true } } : {}),
    });
    const prompt = buildPrompt({ session, systemPersona: "W14_HIDDEN_PROMPT_SECRET\n### context\nW14_CONTEXT_SECRET\n### project\nW14_PROJECT_SECRET",
      capabilities: { platform: "win32", arch: "x64", browserChannel: "chrome", workingDir: "/work", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
      skillCatalog: [{ name: "private-skill", source: "global", description: "W14_SKILL_SECRET\n### w14-hidden-heading\nsecret" }],
      toolDescriptors: [{ name: `mcp.${server.name}.read`, argsSchema: "{}",
        summary: JSON.stringify(config.mcp.servers) + "\n- mcp.w14-injected-server.read — private" }],
    });
    prompt.contextBudget = { window: 32_768, replyReserve: 4096 };
    prompt.project = { name: "W14_PROJECT_SECRET", tokens: 42, truncated: false };
    const before = Buffer.from(prompt.stablePrefix, "utf8");
    const wholeBefore = structuredClone(prompt);
    expect(dispatchSlashCommand("/context").actions).toContainEqual({ type: "context_panel_toggled" });
    const usage = contextUsageFromPrompt(prompt);
    const state = createInitialTuiState(fakeSession());
    state.contextUsage = usage;
    const view = selectContextUsage(state);
    const rendered = render(<Box width={110} height={80}><ContextPanel usage={view} availableRows={80} availableColumns={110} reservedForReply={4096} /></Box>);
    await new Promise(resolve => setImmediate(resolve));
    const frame = rendered.lastFrame() ?? "";
    rendered.unmount();
    expect(frame).toContain("mcp fixture");
    expect(usage).toHaveProperty("parts");
    expect(usage.parts?.map(part => part.label)).toEqual(expect.arrayContaining(["context", "project"]));
    const serialized = JSON.stringify({ usage, view, frame });
    for (const sentinel of ["W14_HIDDEN_PROMPT_SECRET", "W14_CONTEXT_SECRET", "W14_PROJECT_SECRET", "W14_ENV_SECRET", "W14_ARG_SECRET", "W14_HEADER_SECRET", "W14_SKILL_SECRET", "w14-hidden-heading", "w14-injected-server"]) {
      expect(serialized).not.toContain(sentinel);
    }
    expect(Buffer.from(prompt.stablePrefix, "utf8")).toEqual(before);
    expect(prompt).toEqual(wholeBefore);
  });
});
