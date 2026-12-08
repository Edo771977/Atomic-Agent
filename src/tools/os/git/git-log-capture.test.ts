import { expect, it, vi } from "vitest";
import { osGitLogTool } from "./git-log.js";
vi.mock("./git-runner.js", async importOriginal => ({
  ...await importOriginal<typeof import("./git-runner.js")>(),
  runGit: async () => ({ exitCode: 0, stdout: "abc\u001fab\u001fFixture\u001ffixture@example.invalid\u001f2026-12-07\u001fpartial subject\u001fbody\u001e", stderr: "", truncated: true, repoRoot: process.cwd() }),
}));
it("keeps the source capture truncation flag even when the formatted commit summary fits", async () => {
  const result = await osGitLogTool.run({ limit: 1 }, { workingDir: process.cwd(), sessionId: "capture-fixture", stepIndex: 0, signal: new AbortController().signal });
  expect(result.details.truncated).toBe(true);
});
