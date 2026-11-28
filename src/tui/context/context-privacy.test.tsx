import { render } from "ink-testing-library";
import { describe, expect, it } from "vitest";
import { getConfig } from "../../config/index.js";
import { buildPrompt } from "../../prompt/build-prompt.js";
import { createEmptySessionState } from "../../session/session-state.js";
import { contextUsageFromPrompt } from "../../session/context-usage.js";
import { createInitialTuiState } from "../tui-state.js";
import { dispatchSlashCommand } from "../commands/slash-command-handler.js";
import { selectContextUsage } from "./select-context-usage.js";
import { ContextPanel } from "./context-panel.js";

describe("/context privacy (W14.1)", () => {
  it.each(["ordinary", "incognito", "hidden"])("shows only measurements for an authorized %s chat and preserves prefix bytes", (kind) => {
    const server = {
      name: "fixture", enabled: true,
      env: { API_KEY: "W14_ENV_SECRET" },
      transport: { type: "stdio" as const, command: "node", args: ["W14_ARG_SECRET"] },
    };
    const remote = { name: "remote", enabled: true,
      transport: { type: "streamable-http" as const, url: "https://example.test", headers: { Authorization: "W14_HEADER_SECRET" } } };
    const config = structuredClone(getConfig());
    config.mcp.servers = [server, remote];
    const session = createEmptySessionState({ id: "context-private", workingDir: "/work",
      ...(kind === "incognito" ? { incognito: { since: 1, owner: "{}" } } : {}),
      ...(kind === "hidden" ? { metadata: { internal: true } } : {}),
    });
    const prompt = buildPrompt({ session, systemPersona: "W14_HIDDEN_PROMPT_SECRET",
      capabilities: { platform: "win32", arch: "x64", browserChannel: "chrome", workingDir: "/work", hasClipboard: false, hasWmctrl: false, hasNotifications: false },
      skillCatalog: [{ name: "private-skill", source: "global", description: "W14_SKILL_SECRET\n### w14-hidden-heading\nsecret" }],
      toolDescriptors: [{ name: `mcp.${server.name}.read`, argsSchema: "{}",
        summary: JSON.stringify(config.mcp.servers) + "\n- mcp.w14-injected-server.read — private" }],
    });
    const before = Buffer.from(prompt.stablePrefix, "utf8");
    const wholeBefore = structuredClone(prompt);
    expect(dispatchSlashCommand("/context").actions).toContainEqual({ type: "context_panel_toggled" });
    const usage = contextUsageFromPrompt(prompt);
    const state = createInitialTuiState();
    state.contextUsage = usage;
    const view = selectContextUsage(state);
    const rendered = render(<ContextPanel usage={view} availableRows={80} availableColumns={110} />);
    const frame = rendered.lastFrame() ?? "";
    rendered.unmount();
    expect(frame).toContain("mcp fixture");
    expect(usage).toHaveProperty("parts");
    const serialized = JSON.stringify({ usage, view, frame });
    for (const sentinel of ["W14_HIDDEN_PROMPT_SECRET", "W14_ENV_SECRET", "W14_ARG_SECRET", "W14_HEADER_SECRET", "W14_SKILL_SECRET", "w14-hidden-heading", "w14-injected-server"]) {
      expect(serialized).not.toContain(sentinel);
    }
    expect(Buffer.from(prompt.stablePrefix, "utf8")).toEqual(before);
    expect(prompt).toEqual(wholeBefore);
  });
});
