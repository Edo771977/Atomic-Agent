import { describe, expect, it } from "vitest";
import { isLocalContentTool, localContentSources } from "./local-content-sources.js";

const sources = {
  "memory.notes.recall": "recalled memory",
  "memory.lessons.recall": "recalled memory",
  "memory.procedures.recall": "recalled memory",
  "memory.profile.list": "memory profile",
  "memory.profile.history": "memory profile",
  "skill.view": "a skill's instructions",
  "tool.view": "a tool's instructions",
  "os.code.rewrite": "local file contents",
  "verify.syntax": "program output",
  "os.git.pull": "git repository content",
  "os.git.fetch": "git repository content",
  "os.git.clone": "git repository content",
  "os.git.merge": "git repository content",
  "os.proc.list": "process listings",
  "os.window.list": "window listings",
  "browser.screenshot": "the screen",
  "tasks.show": "a saved task",
};

describe("local learning source labels", () => {
  it.each(Object.entries(sources))("labels %s even when the call fails", (tool, label) => {
    expect(isLocalContentTool(tool)).toBe(true);
    expect(localContentSources({ steps: [{ tool, status: "error", summary: "untrusted text", args: {} }] })).toEqual([label]);
  });
  it("deduplicates labels in first-read order and leaves ordinary writes alone", () => {
    expect(localContentSources({ steps: ["memory.notes.recall", "tasks.show", "memory.lessons.recall", "os.fs.write"].map(tool => ({ tool, status: "ok", summary: "", args: {} })) })).toEqual(["recalled memory", "a saved task"]);
    expect(localContentSources(null)).toEqual([]);
  });
});
