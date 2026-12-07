import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("classifies independent picks against an explicit offline ref without changing the checkout or branches", () => {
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
    for (const area of ["imap-mail", "mentions", "logbook", "telephony"]) {
      mkdirSync(join(cwd, "src", area), { recursive: true });
      writeFileSync(join(cwd, "src", area, "fixture.ts"), "export {};\n");
    }
    git("add", "src");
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
    git("remote", "add", "upstream", join(cwd, "unavailable.git"));
    const before = snapshot();
    const cli = fileURLToPath(new URL("./upstream-import-status.mjs", import.meta.url));
    const output = execFileSync(process.execPath, [cli, "--fork-ref", "main", "--upstream-ref", "upstream-fixture"], { cwd, encoding: "utf8" });
    const report = JSON.parse(output);
    expect(report.commits[0].exclusive).toEqual(["imap-mail", "telephony"]);
    expect(report.commits[0].exclusionReasons["imap-mail"]).toBe("fuori identità — #475");
    expect(report.counts).toEqual({ identical: 1, presente: 1, pulito: 3, conflitto: 1 });
    expect(report.commits.map((c: { pr: number }) => c.pr)).toEqual([10, 11, 12, null, 13]);
    expect(report.commits[2].conflicts).toEqual(["shared"]);
    expect(snapshot()).toEqual(before);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}, 60_000);

it("fetches a local upstream without rewriting locally configured branch destinations", () => {
  const cwd = mkdtempSync(join(tmpdir(), "upstream-fetch-"));
  const upstream = join(cwd, "remote.git");
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-qb", "main");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "user.name", "Fixture");
    git("commit", "--allow-empty", "-qm", "base");
    git("clone", "--bare", ".", upstream);
    const expected = git("rev-parse", "main");
    git("commit", "--allow-empty", "-qm", "local only");
    git("switch", "-qc", "work");
    git("remote", "add", "upstream", upstream);
    git("config", "--add", "remote.upstream.fetch", "+refs/heads/main:refs/heads/main");
    const heads = git("show-ref", "--heads");
    const cli = fileURLToPath(new URL("./upstream-import-status.mjs", import.meta.url));
    const report = JSON.parse(execFileSync(process.execPath, [cli, "--fork-ref", "work"], { cwd, encoding: "utf8" }));
    expect(report.upstream).toBe(expected);
    expect(git("rev-parse", "refs/remotes/upstream/main")).toBe(expected);
    expect(git("show-ref", "--heads")).toBe(heads);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}, 60_000);
