import { describe, expect, it } from "vitest";
import { COMPOSER_SWITCH_KEY_LABEL } from "../composer-switch/composer-switch-key-bindings.js";
import { MENU_LEADER_LABEL } from "../menu/menu-keys.js";
import { KEYS_HELP, formatKeysHelp } from "./keys-help.js";
import { dispatchSlashCommand } from "./slash-command-handler.js";

describe("keys block in /help (ATO-2772)", () => {
  it("shows the supported model switch and omits the retired shortcut", () => {
    expect(formatKeysHelp()).toContain(COMPOSER_SWITCH_KEY_LABEL);
    expect(formatKeysHelp()).not.toContain("ctrl+p");
  });

  it("explains context-dependent chat actions", () => {
    const keys = new Map(KEYS_HELP);
    expect(keys.get("tab")).toMatch(/suggestion.*focus/);
    expect(keys.get("esc")).toMatch(/turn.*1.*confirm/);
    expect(keys.get("ctrl+c")).toMatch(/selection.*abort.*quit/);
  });

  it("uses the labels the key handlers use", () => {
    const keys = KEYS_HELP.map(([key]) => key);
    expect(keys).toContain(MENU_LEADER_LABEL);
    expect(keys).toContain(COMPOSER_SWITCH_KEY_LABEL);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("is printed after the slash commands", () => {
    const text = dispatchSlashCommand("/help").systemMessage ?? "";
    expect(text.indexOf("keys:")).toBeGreaterThan(text.indexOf("slash commands:"));
    expect(text).toContain(COMPOSER_SWITCH_KEY_LABEL);
  });
});
