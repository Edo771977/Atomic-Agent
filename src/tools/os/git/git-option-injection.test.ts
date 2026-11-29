import { gitTestMetadataProbe } from "./test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { osGitBlameTool } from "./git-blame.js";
import { osGitDiffTool } from "./git-diff.js";
import { osGitLogTool } from "./git-log.js";
import { osGitShowTool } from "./git-show.js";
import { buildOsGitAddTool } from "./git-add.js";
import { buildOsGitCommitTool } from "./git-commit.js";
import * as runner from "./git-runner.js";
import {
  makeCtx,
  makeGitRepo,
  makeApprovingGate,
  runGitRaw,
  writeRepoFile,
} from "./test-helpers.js";

// A revision argument reaches git before `--`, where a leading dash makes
// it an option: `--no-index` turns diff's pathspecs into arbitrary files,
// `--contents=` feeds blame any file, `--output=` writes one.
describe("git read tools refuse revisions that are options", () => {
  let repo: string;
  let outside: string;
  beforeEach(async () => {
    repo = await makeGitRepo();
    outside = mkdtempSync(join(tmpdir(), "git-outside-"));
    writeFileSync(join(outside, "key"), "OUTSIDE-SECRET\n");
    await writeRepoFile(repo, "a", "tracked\n");
    await runGitRaw(repo, ["add", "."]);
    await runGitRaw(repo, ["commit", "-m", "seed"]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(repo, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("os.git.diff refuses --no-index as a revisionRange", async () => {
    await expect(
      osGitDiffTool.run(
        { revisionRange: "--no-index", paths: [join(outside, "key"), "a"] },
        makeCtx(repo),
      ),
    ).rejects.toThrow(/revisionRange.*must not start with '-'/);
  });

  it("os.git.diff refuses --output= as a revisionRange", async () => {
    const target = join(outside, "written");
    await expect(
      osGitDiffTool.run({ revisionRange: `--output=${target}` }, makeCtx(repo)),
    ).rejects.toThrow(/must not start with '-'/);
    expect(existsSync(target)).toBe(false);
  });

  it("os.git.blame refuses --contents= as a revision", async () => {
    await expect(
      osGitBlameTool.run(
        { revision: `--contents=${join(outside, "key")}`, path: "a" },
        makeCtx(repo),
      ),
    ).rejects.toThrow(/revision.*must not start with '-'/);
  });

  it("os.git.show and os.git.log refuse option-shaped revisions", async () => {
    const target = join(outside, "written");
    await expect(
      osGitShowTool.run({ revision: `--output=${target}` }, makeCtx(repo)),
    ).rejects.toThrow(/must not start with '-'/);
    await expect(
      osGitLogTool.run({ revisionRange: `--output=${target}` }, makeCtx(repo)),
    ).rejects.toThrow(/must not start with '-'/);
    expect(existsSync(target)).toBe(false);
  });

  it("still accepts ordinary revisions", async () => {
    const show = await osGitShowTool.run({ revision: "HEAD" }, makeCtx(repo));
    expect(show.status).toBe("ok");
    const log = await osGitLogTool.run({ revisionRange: "HEAD" }, makeCtx(repo));
    expect(log.status).toBe("ok");
    const blame = await osGitBlameTool.run(
      { revision: "HEAD", path: "a" },
      makeCtx(repo),
    );
    expect(blame.status).toBe("ok");
  });

  it("keeps real revision expressions, ranges and message searches usable", async () => {
    await writeRepoFile(repo, "a", "second\n");
    await runGitRaw(repo, ["commit", "-am", "messaggio"]);
    await runGitRaw(repo, ["tag", "v1.0.0"]);
    await runGitRaw(repo, ["branch", "feature"]);
    await runGitRaw(repo, ["config", "branch.main.remote", "."]);
    await runGitRaw(repo, ["config", "branch.main.merge", "refs/heads/feature"]);
    const sha = (await runGitRaw(repo, ["rev-parse", "HEAD"])).stdout.trim();
    for (const revision of ["HEAD~1", "HEAD^", "@{u}", "v1.0.0", sha, ":/messaggio"]) {
      expect((await osGitShowTool.run({ revision }, makeCtx(repo))).status, revision).toBe("ok");
    }
    expect((await osGitLogTool.run({ revisionRange: "main..feature" }, makeCtx(repo))).status).toBe("ok");
    expect((await osGitDiffTool.run({ revisionRange: "main..feature" }, makeCtx(repo))).status).toBe("ok");
  });

  it("passes every pathspec after --, including an explicitly relative dash filename", async () => {
    await writeRepoFile(repo, "-x", "a file\n");
    const calls: string[][] = [];
    const original = runner.runGit;
    vi.spyOn(runner, "runGit").mockImplementation(async input => {
        const metadata = gitTestMetadataProbe(input);
        if (metadata !== undefined) return metadata;
      calls.push(input.args);
      return original(input);
    });
    const options = { approvals: makeApprovingGate(), approvalRequired: true };
    const ctx = makeCtx(repo);
    expect((await buildOsGitAddTool(options).run({ paths: ["./-x"] }, ctx)).status).toBe("ok");
    expect((await buildOsGitCommitTool(options).run({ paths: ["./-x"], message: "add file" }, ctx)).status).toBe("ok");
    expect((await osGitBlameTool.run({ path: "./-x" }, ctx)).status).toBe("ok");
    expect((await osGitDiffTool.run({ paths: ["./-x"] }, ctx)).status).toBe("ok");
    expect((await osGitLogTool.run({ path: "./-x" }, ctx)).status).toBe("ok");
    const withPath = calls.filter(args => args.includes("./-x"));
    expect(withPath.length).toBeGreaterThanOrEqual(6);
    for (const args of withPath) {
      expect(args.indexOf("--")).toBeGreaterThan(0);
      expect(args.indexOf("./-x")).toBeGreaterThan(args.indexOf("--"));
    }
  });
});
