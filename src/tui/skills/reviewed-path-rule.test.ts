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
    expect(approved.rule?.data.body).toBe("Prefer short sentences.");
    expect(approved.text).toBe(ordinary.text);
    expect(approved.attached).toBe(true);
    admitted.length = 0;
    approved.recheck();
    expect(admitted).toContain(ruleFile);
    await writeFile(ruleFile, "---\npaths: '*.csv'\n---\nUse columns.");
    expect((await snapshotOwnCommand(command, "", root, admit, clean, rule)).attached).toBe(false);
    await writeFile(file, "Discuss note.txt");
    await writeFile(ruleFile, "---\npaths: '*.txt'\n---\nPrefer short sentences.");
    expect((await snapshotOwnCommand(command, "", root, admit, clean, rule)).attached).toBe(false);
  } finally { await rm(root,{recursive:true,force:true}); }
});
import { CommandReview } from "./command-review.js";
it("can review an ordinary request with one selected rule without creating a command file", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(),"rule-request-")));
  const source = ".cursor/rules/notes.mdc";
  try {
    await mkdir(join(root,".cursor/rules"),{recursive:true});
    await writeFile(join(root,source),"---\nglobs: *.txt\n---\nFirst revision.");
    const snap = await snapshotOwnCommand(null, "Describe this project.", root, () => {}, () => {}, source);
    expect(snap.attached).toBe(false);
    expect(snap.text).toContain("Describe this project.");
    expect(snap.text).not.toContain("First revision");
    await writeFile(join(root,source),"---\nglobs: *.txt\n---\nLater revision.");
    expect(snap.rule?.data.body).toBe("First revision.");
    const scope = {session:"s",birth:"b",folder:root};
    const review = new CommandReview();
    const staged = review.stage(scope, snap.text,snap.recheck,{selection:snap.rule!,attached:false,recheck:snap.recheck});
    review.consume(scope,staged.code,(text,turn) => {
      expect(text).toBe(snap.text);
      expect(turn.rule?.selection.data.body).toBe("First revision.");
    });
  } finally { await rm(root,{recursive:true,force:true}); }
});
