import { mkdtemp, mkdir, writeFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { snapshotOwnCommand } from "./own-command-snapshot.js";

it("attaches only a selected rule for a completed admitted reference read", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "reviewed-rule-")));
  const file = join(root, "review.md");
  const rule = ".atomic-agent/rules/notes.md";
  const ruleFile = join(root, rule);
  const command = {dir: root, file, name: "review", description: "", source: "profile" as const};
  const admitted: string[] = [];
  const admit = (path: string) => { admitted.push(path); };
  const clean = () => {};
  try {
    await mkdir(join(root, ".atomic-agent/rules"), {recursive: true});
    await writeFile(ruleFile, "---\npaths: '*.txt'\n---\nPrefer short sentences.");
    await writeFile(join(root,"note.txt"), "fixture");
    await writeFile(file,"Read @{note.txt}");
    const ordinary = await snapshotOwnCommand(command, "", root, admit, clean);
    expect(ordinary.text).not.toContain("short sentences");
    const approved = await snapshotOwnCommand(command, "", root, admit, clean, rule);
    expect(approved.text).toContain("Prefer short sentences.");
    expect(approved.text).toContain('"ruleData"');
    admitted.length = 0;
    approved.recheck();
    expect(admitted).toContain(ruleFile);
    await writeFile(ruleFile, "---\npaths: '*.csv'\n---\nUse columns.");
    expect((await snapshotOwnCommand(command, "", root, admit, clean, rule)).text).not.toContain("ruleData");
    await writeFile(file, "Discuss note.txt");
    await writeFile(ruleFile, "---\npaths: '*.txt'\n---\nPrefer short sentences.");
    expect((await snapshotOwnCommand(command, "", root, admit, clean, rule)).text).not.toContain("ruleData");
  } finally { await rm(root,{recursive:true,force:true}); }
});
