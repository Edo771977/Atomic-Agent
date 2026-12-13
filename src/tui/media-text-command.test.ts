import { afterEach, expect, it, vi } from "vitest";
import * as configs from "../config/index.js";
import { dispatchSlashCommand } from "./commands/slash-command-handler.js";
import { filterSlashCommands, SLASH_COMMANDS } from "./commands/slash-commands.js";
import { MENU, menuRoots, toSlashCommands } from "./menu/menu-registry.js";

function enable(enabled: boolean) {
  vi.spyOn(configs, "getConfig").mockReturnValue({
    browser: { scenarios: { enabled: false } }, tools: { mediaText: { enabled } },
  } as configs.AtomicAgentConfig);
}
afterEach(() => vi.restoreAllMocks());

it("off preserves the menu, help and autocomplete and uses ordinary unknown-command feedback", () => {
  enable(false);
  expect(menuRoots("session")).toEqual(MENU.filter(row => row.group === "session" && !row.parent));
  expect(toSlashCommands().map(row => row.name)).not.toContain("media-text");
  expect(filterSlashCommands("")).toEqual(SLASH_COMMANDS);
  expect(filterSlashCommands("media-text")).toEqual([]);
  const ordinary = dispatchSlashCommand("/fixture-unknown clip.wav");
  expect(dispatchSlashCommand("/media-text clip.wav")).toEqual({
    ...ordinary,
    systemMessage: ordinary.systemMessage?.replace("fixture-unknown", "media-text"),
  });
  for (const verb of ["attach", "detach"]) {
    expect(dispatchSlashCommand(`/media-text ${verb}`)).toEqual(dispatchSlashCommand(`/media-text clip.wav`));
  }
});
it.each(["attach", "detach"] as const)("routes the human %s verb without requesting a transcription", verb => {
  enable(true);
  expect(dispatchSlashCommand(`/media-text ${verb}`)).toMatchObject({ actions: [], mediaTextAttachment: verb });
  expect(dispatchSlashCommand(`/media-text "${verb}"`)).toMatchObject({ actions: [], mediaTextPath: verb });
});
it.each([["a.wav", "a.wav"], ["sub/a.wav", "sub/a.wav"], ['"sub/voce città.wav"', "sub/voce città.wav"],
  ['"LONGPR~1\\VOCE.WAV"', "LONGPR~1\\VOCE.WAV"], ["'sub/voce città.wav'", "sub/voce città.wav"]])(
  "routes %s only to the human command", (arg, path) => {
    enable(true);
    expect(menuRoots("session").some(row => row.id === "session.media-text")).toBe(true);
    expect(filterSlashCommands("media-text")[0]?.name).toBe("media-text");
    expect(dispatchSlashCommand("/media-text " + arg)).toMatchObject({ actions: [], mediaTextPath: path });
  },
);
it.each(["", "a.wav b.wav", '"a.wav" "b.wav"', '""', '"a.wav', "D:\\a.wav", "D:a.wav", "/a.wav"])(
  "shows usage without dispatching invalid input %s", arg => {
    enable(true);
    const result = dispatchSlashCommand("/media-text " + arg);
    expect(result.systemMessage).toContain("Usage: /media-text <file>");
    expect(result).not.toHaveProperty("mediaTextPath");
  },
);
