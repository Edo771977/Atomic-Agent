import { describe, expect, it } from "vitest";

import { CliOutdatedWarnings, cliOutdatedEvent, cliOutdatedNotice } from "./cli-outdated-notice.js";

/** ATO-2523: the chat line and the once-per-session rule for an outdated subscription CLI. */

const CLAUDE = {
  cli: "claude" as const,
  productName: "Claude Code",
  version: "2.1.0",
  minimum: "2.1.22",
  updateCommands: ["claude update"],
};

describe("cliOutdatedNotice", () => {
  it("names the CLI, its version, the command and the minimum", () => {
    expect(cliOutdatedNotice(CLAUDE)).toBe(
      "Claude Code 2.1.0 is out of date: run `claude update` (Atomic Agent needs 2.1.22 or newer).",
    );
  });

  it("offers each command on a platform with two, and only npm on Windows", () => {
    expect(
      cliOutdatedNotice({ productName: "Codex", version: "0.121.0", minimum: "0.122.0", updateCommands: ["npm install -g @openai/codex@latest", "brew upgrade codex"] }),
    ).toBe("Codex 0.121.0 is out of date: run `npm install -g @openai/codex@latest` or `brew upgrade codex` (Atomic Agent needs 0.122.0 or newer).");
    expect(
      cliOutdatedNotice({ productName: "Codex", version: "0.121.0", minimum: "0.122.0", updateCommands: ["npm install -g @openai/codex@latest"] }),
    ).not.toContain("brew");
  });

  it("has no long dash", () => {
    expect(cliOutdatedNotice(CLAUDE)).not.toMatch(/\u2014/);
  });
});

describe("cliOutdatedEvent", () => {
  it("is said once per session and CLI", () => {
    const warnings = new CliOutdatedWarnings();
    expect(cliOutdatedEvent(CLAUDE, warnings, "s1", 0)).toEqual({ type: "cli_outdated", stepIndex: 0, ...CLAUDE });
    expect(cliOutdatedEvent(CLAUDE, warnings, "s1", 3)).toBeNull();
    expect(cliOutdatedEvent(CLAUDE, warnings, "s2", 0)).not.toBeNull();
    expect(cliOutdatedEvent({ ...CLAUDE, cli: "codex", version: "0.121.0" }, warnings, "s1", 1)).not.toBeNull();
  });

  it("says nothing for a completion without the mark", () => {
    expect(cliOutdatedEvent(undefined, new CliOutdatedWarnings(), "s1", 0)).toBeNull();
  });
});

describe("closed outdated CLI projection", () => {
  it("rebuilds the outward fields and copies no arbitrary product, minimum or command", () => {
    const event = cliOutdatedEvent({
      ...CLAUDE, productName: "RAW-OUTPUT", minimum: "arbitrary", updateCommands: ["arbitrary-command"],
    }, new CliOutdatedWarnings(), "s1", 0);
    expect(event).toEqual({ type: "cli_outdated", stepIndex: 0, ...CLAUDE });
  });

  it.each(["2.1.0 suffix", "000000000000000000000000.1.0", "2.1.0\n", "2.1.22"])(
    "does not emit malformed, overlong or supported version %j or burn the once guard",
    version => {
      const warnings = new CliOutdatedWarnings();
      expect(cliOutdatedEvent({...CLAUDE, version}, warnings, "s1", 0)).toBeNull();
      expect(cliOutdatedEvent(CLAUDE, warnings, "s1", 1)).toMatchObject({ version: "2.1.0" });
    },
  );
});
