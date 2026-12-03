import { describe, expect, it } from "vitest";
import { CommandReview } from "./command-review.js";

describe("individual TUI command review", () => {
  const scope = { session: "s", birth: "born", folder: "fixture" };
  it("submits exactly the preview once, including a literal mention", () => {
    const review = new CommandReview();
    const text = "Reviewed @fixture\nline two";
    const preview = review.stage(scope, text);
    expect(preview.text).toBe(text);
    expect(review.consume(scope, preview.code)).toBe(text);
    expect(() => review.consume(scope, preview.code)).toThrow();
  });
  it.each(["session", "birth", "folder"] as const)("invalidates a changed %s", key => {
    const review = new CommandReview();
    const preview = review.stage(scope, "sample");
    expect(() => review.consume({ ...scope, [key]: "other" }, preview.code)).toThrow();
    expect(() => review.consume(scope, preview.code)).toThrow();
  });
  it("clears a confirmed snapshot when its read policy has changed", () => {
    const review = new CommandReview();
    const preview = review.stage(scope, "sample", () => { throw new Error("policy changed"); });
    expect(() => review.consume(scope, preview.code)).toThrow("policy changed");
    expect(() => review.consume(scope, preview.code)).toThrow(/expired/);
  });
  it("revokes the earlier preview and rejects a control or oversized payload", () => {
    const review = new CommandReview();
    const first = review.stage(scope, "first");
    review.stage(scope, "second");
    expect(() => review.consume(scope, first.code)).toThrow();
    expect(() => review.stage(scope, "\u001b[0m")).toThrow();
    expect(() => review.stage(scope, "a".repeat(8193))).toThrow();
  });
});
import { snapshotOwnCommand } from "./own-command-snapshot.js";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

it("checks each named file before reading and admits the read again at confirmation", async () => {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(),"own-input-")));
  try {
    const dir=join(folder,"commands");
    mkdirSync(dir);
    const file=join(dir,"sample.md");
    writeFileSync(file,"Use @{note.txt}");
    const selected={name:"sample",description:"sample",source:"profile" as const,dir,file};
    let allowed=false;
    const admit=(path:string) => {
      if (path===join(folder,"note.txt") && !allowed) throw new Error("separate consent");
    };
    await expect(snapshotOwnCommand(selected,"",folder,admit,()=>{})).rejects.toThrow("separate consent");
    writeFileSync(join(folder,"note.txt"),"fixture");
    allowed=true;
    const snap=await snapshotOwnCommand(selected,"",folder,admit,()=>{});
    expect(snap.text).toContain('"text":"fixture"');
    allowed=false;
    expect(snap.recheck).toThrow("separate consent");
  } finally { rmSync(folder,{recursive:true,force:true}); }
});
it("preserves ordinary Unicode including decomposed text at the UTF-8 byte limit", () => {
  const scope = {session:"s",birth:"b",folder:"w"};
  const review = new CommandReview();
  const head = "caffè e\u0301 漢字。";
  const exact = head + "a".repeat(8192 - Buffer.byteLength(head));
  const preview = review.stage(scope, exact);
  expect(review.consume(scope,preview.code)).toBe(exact);
  expect(() => review.stage(scope,exact+"è")).toThrow();
  for (const bad of ["\u001b[0m","ab\u202ecd","a\ud800","\u0085", "\u2067hidden"]) {
    expect(() => review.stage(scope,bad)).toThrow();
  }
});

it("preserves Unicode file text and rejects terminal controls before JSON escaping", async () => {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(),"own-unicode-")));
  try {
    const file = join(folder,"example.md");
    const included = join(folder,"資料.txt");
    writeFileSync(file, "Rileggi caffè e\u0301 @{資料.txt}");
    const command = {name:"example", description:"example", source:"profile" as const, dir:folder, file};
    writeFileSync(included, "你好\r\nperché");
    const snap = await snapshotOwnCommand(command, "", folder, () => {}, () => {});
    expect(snap.text).toContain("caffè e\u0301");
    expect(snap.text).toContain(JSON.stringify("你好\r\nperché"));
    writeFileSync(included,"test\u001b[0m");
    await expect(snapshotOwnCommand(command,"",folder,()=>{},()=>{})).rejects.toThrow(/control/);
  } finally { rmSync(folder,{recursive:true,force:true}); }
});
