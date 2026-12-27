import { expect, it, vi } from "vitest";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { capBatchSummaries } from "../agent/batch-summary-cap.js";
import { osClipboardReadTool } from "./os/clipboard.js";
import { osFsReadTool } from "./os/fs/fs-read.js";
import { osGitDiffTool } from "./os/git/git-diff.js";
import { osGitBlameTool } from "./os/git/git-blame.js";
import { osGitShowTool } from "./os/git/git-show.js";
import { makeCtx, makeGitRepo, runGitRaw } from "./os/git/test-helpers.js";
import { ToolRegistry } from "./tool-registry.js";
import { ToolOutputSpill } from "./tool-output-spill.js";

vi.mock("clipboardy", () => ({ default: { read: async () => "private\n".repeat(6000) } }));

it.runIf(process.env.ATOMIC_AGENT_TEST_LOCAL_PREVIEWS === "1")(
  "keeps real Git headers and the saved path across a three-call batch, reads through EOF",
  async () => {
    const repo = await makeGitRepo("local preview ");
    const baseDir = join(repo, "saved files");
    const registry = new ToolRegistry({ outputSpill: new ToolOutputSpill({ baseDir }) });
    for (const tool of [osGitDiffTool, osGitShowTool, osGitBlameTool, osFsReadTool, osClipboardReadTool]) {
      registry.register(tool);
    }
    const ctx = makeCtx(repo);
    const path = "sub folder/z file.txt";
    const git = (...args: string[]) => runGitRaw(repo, args);
    try {
      await mkdir(join(repo, "sub folder"));
      await writeFile(join(repo, "old name"), "rename me\n");
      await git("add", ".");
      await git("commit", "-qm", "base");
      await git("mv", "old name", "new name");
      await writeFile(join(repo, "binary file"), Buffer.from([0, 1, 2]));
      await writeFile(join(repo, path), Array.from({ length: 6000 }, (_, i) => "row " + (i + 1)).join("\n") + "\n");
      await git("add", ".");
      await git("commit", "-qm", "mixed files");
      const calls = [
        { tool: "os.git.diff", args: { revisionRange: "HEAD~1..HEAD" }, header: "diff --git" },
        { tool: "os.git.show", args: {}, header: "commit " },
        { tool: "os.git.blame", args: { path }, header: "1 | row 1" },
      ];
      const clip = await registry.invoke("os.clipboard.read", {}, ctx);
      expect(clip.details.fullOutputPath).toBeUndefined();
      for (const call of calls) {
        const hidden = await registry.invoke(call.tool, call.args, { ...ctx, incognito: true });
        expect(hidden.details.fullOutputPath).toBeUndefined();
        expect(hidden.summary.slice(0, 200)).toContain(call.header);
      }
      expect(await readdir(baseDir).catch((e: NodeJS.ErrnoException) => e.code)).toBe("ENOENT");
      const results = await Promise.all(calls.map(c => registry.invoke(c.tool, c.args, ctx)));
      const summaries = capBatchSummaries(results, calls, 6000);
      expect(summaries[0]).toContain("Binary files");
      expect(summaries[0]).toContain("rename from old name");
      expect(summaries[0]).toContain(path);
      for (const [i, summary] of summaries.entries()) {
        const saved = results[i]!.details.fullOutputPath;
        expect(typeof saved).toBe("string");
        expect(summary.split("\n")[0]).toContain(String(saved));
        expect(summary.split("\n")[0]).toContain("os.fs.read");
        expect(summary.split("\n")[1]).toContain(calls[i]!.header);
        const page = await registry.invoke("os.fs.read", { path: saved, offset: -2 }, ctx);
        expect(page.summary).toContain("row 6000");
        expect(page.truncated).toBe(false);
      }
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  },
);
