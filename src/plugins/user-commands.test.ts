import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { listUserCommands, renderUserCommand, type UserCommandOptions } from "./user-commands.js";

describe("command names and selected template", () => {
  let root: string, opts: UserCommandOptions;
  const put = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "own-template-")));
    opts = { workingDir: join(root, "work"), stateDir: join(root, "profile"), includeProject: true };
    mkdirSync(opts.workingDir);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  it("lists nested names without reading a description from project text", async () => {
    put(join(opts.workingDir, ".claude", "commands", "Team", "check.md"), "---\ndescription: hidden\n---\nCheck $1 and @{doc.md}");
    const [row] = listUserCommands(opts).commands;
    expect(row).toMatchObject({ name: "team:check", description: "team:check", source: "project" });
    expect((await renderUserCommand(row!, "fixture")).text).toBe("Check fixture and @doc.md");
    expect(listUserCommands({ ...opts, includeProject: false }).commands).toEqual([]);
  });
  it("reserves a profile name even when its actual file exceeds the preview limit", async () => {
    put(join(opts.stateDir, "commands", "same.md"), "x".repeat(8193));
    put(join(opts.workingDir, ".atomic-agent", "commands", "same.md"), "other");
    const [row] = listUserCommands(opts).commands;
    expect(row!.source).toBe("profile");
    await expect(renderUserCommand(row!, "")).rejects.toThrow();
  });
  it("reports invalid names and rejects broken front matter at the individual preview", async () => {
    put(join(opts.stateDir, "commands", "bad name.md"), "a");
    put(join(opts.stateDir, "commands", "one.md"), "---\na: [broken\n---\ntext");
    const list = listUserCommands(opts);
    expect(list.problems).toHaveLength(1);
    await expect(renderUserCommand(list.commands[0]!, "")).rejects.toThrow(/front matter/);
  });
});
