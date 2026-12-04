import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("classifies independent picks against one fork tree without changing the checkout or branches", () => {
  const cwd = mkdtempSync(join(tmpdir(), "upstream-status-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  function commit(file: string, value: string, title: string) {
    writeFileSync(join(cwd, file), value);
    git("add", "--", file);
    git("commit", "-qm", title);
  }
  try {
    git("init", "-qb", "main");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "user.name", "Fixture");
    commit("shared", "base", "base");
    git("branch", "upstream-fixture");
    commit("shared", "fork", "fork");
    writeFileSync(join(cwd, "extra"), "extra");
    git("add", "extra");
    commit("already", "same", "adapted");
    commit("identical", "same", "identical in fork");
    git("switch", "-q", "upstream-fixture");
    commit("clean", "new", "clean (#10)");
    commit("already", "same", "present (#11)");
    commit("shared", "different", "conflict (#12)");
    commit("identical", "same", "identical upstream");
    commit("release", "direct", "direct upstream commit");
    git("switch", "-qc", "upstream-topic");
    commit("topic", "change", "topic without PR in title");
    git("switch", "-q", "upstream-fixture");
    git("merge", "--no-ff", "-qm", "Merge pull request #13 from fixture/topic", "upstream-topic");
    git("switch", "-q", "main");
    writeFileSync(join(cwd, "dirty"), "keep");
    const snapshot = () => [git("status", "--porcelain"), git("show-ref", "--heads"), git("symbolic-ref", "HEAD")];
    const before = snapshot();
    const cli = fileURLToPath(new URL("./upstream-import-status.mjs", import.meta.url));
    const output = execFileSync(process.execPath, [cli, "--fork-ref", "main", "--upstream-ref", "upstream-fixture"], { cwd, encoding: "utf8" });
    const report = JSON.parse(output);
    expect(report.counts).toEqual({ identical: 1, presente: 1, pulito: 3, conflitto: 1 });
    expect(report.commits.map((c: { pr: number }) => c.pr)).toEqual([10, 11, 12, null, 13]);
    expect(report.commits[2].conflicts).toEqual(["shared"]);
    expect(snapshot()).toEqual(before);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}, 60_000);
