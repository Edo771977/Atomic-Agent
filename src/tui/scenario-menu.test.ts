/** Simulated: live configuration, menu, palette and command resolution. */
import { afterEach, expect, it, vi } from "vitest";
import * as configs from "../config/index.js";
import { MENU, menuRoots, toSlashCommands } from "./menu/menu-registry.js";
import { SLASH_COMMANDS, filterSlashCommands, skillSlashCommands, pluginSlashCommands } from "./commands/slash-commands.js";
import { dispatchSlashCommand } from "./commands/slash-command-handler.js";
afterEach(() => vi.restoreAllMocks());
it("off palette and menu match main, while enabled exposes the scenario command", () => {
 const config = { browser: { scenarios: { enabled: false } } } as configs.AtomicAgentConfig; vi.spyOn(configs, "getConfig").mockReturnValue(config);
 expect(filterSlashCommands("")).toEqual(SLASH_COMMANDS);
 expect(toSlashCommands().map(r => r.name)).not.toContain("scenario"); expect(filterSlashCommands("").map(r => r.name)).not.toContain("scenario"); expect(menuRoots("session").map(r => r.id)).toEqual(MENU.filter(r => r.group === "session" && !r.parent && r.id !== "session.scenario").map(r => r.id));
 config.browser.scenarios!.enabled = true;
 expect(toSlashCommands().map(r => r.name)).toContain("scenario"); expect(filterSlashCommands("").map(r => r.name)).toContain("scenario"); expect(menuRoots("session").some(r => r.id === "session.scenario")).toBe(true);
});
it("off scenario does not shadow a skill or a plugin alias named scenario", () => {
 vi.spyOn(configs, "getConfig").mockReturnValue({ browser: { scenarios: { enabled: false } } } as configs.AtomicAgentConfig);
 const skills = skillSlashCommands({ rows: [{ name: "scenario", description: "user skill" }] } as never);
 expect(dispatchSlashCommand("/scenario ordinary", skills)).toHaveProperty("skillInvocation", { name: "scenario", input: "ordinary" });
 const plugins = pluginSlashCommands([{ name: "fixture:scenario", command: "scenario", description: "user plugin" }] as never);
 expect(dispatchSlashCommand("/scenario ordinary", plugins)).toHaveProperty("pluginCommandInvocation", { name: "fixture:scenario", args: "ordinary" });
});

it("off scenario uses the ordinary unknown-command feedback without a setting hint", () => {
  vi.spyOn(configs, "getConfig").mockReturnValue({ browser: { scenarios: { enabled: false } } } as configs.AtomicAgentConfig);
  const unknown = dispatchSlashCommand("/night24-unknown replay ordinary");
  expect(dispatchSlashCommand("/scenario replay ordinary")).toEqual({
    ...unknown,
    systemMessage: unknown.systemMessage?.replace("/night24-unknown", "/scenario"),
  });
});
