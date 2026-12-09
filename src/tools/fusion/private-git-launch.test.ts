import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
const calls = vi.hoisted(() => ({ run: vi.fn(), prepare: vi.fn(), spawn: vi.fn(), filtered: vi.fn(), kill: vi.fn() }));
vi.mock("../../sandbox/sandbox-git.js", async original => ({ ...await original<typeof import("../../sandbox/sandbox-git.js")>(), runSandboxGit: calls.run, prepareSandboxGit: calls.prepare, spawnSandboxGit: calls.spawn }));
vi.mock("../../sandbox/command-job-spawn.js", () => ({ spawnWithFilter: calls.filtered }));
vi.mock("../../sandbox/kill-process-tree.js", () => ({ killProcessTree: calls.kill }));
import { preparePrivateGitSnapshot } from "./private-git-workspace.js";
let root: string;
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); if (root) rmSync(root, { recursive: true, force: true }); });
it("imports both private Git streams through the shared sandbox attestation seam", async () => {
  root = mkdtempSync(join(tmpdir(), "private git launch "));
  vi.stubEnv("ATOMIC_AGENT_SANDBOX", "off");
  const oid = "a".repeat(40), sentinel = Error("inert launch captured");
  calls.run.mockImplementation(async (args: string[]) => ({ exitCode: 0, stdout: args.includes("--show-object-format") ? "sha1\n"
    : args.includes("--git-path") ? join(root, "missing-fixture") : args.includes("rev-list") ? oid + "\n"
    : args.includes("cat-file") ? `${oid} blob 1\n` : "", stderr: "", timedOut: false, truncated: false, inputTruncated: false }));
  calls.prepare.mockReturnValue({ command: "fixture", args: [], env: {} });
  calls.filtered.mockImplementation(() => { throw sentinel; });
  const child = Object.assign(new EventEmitter(), { exitCode: null, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  calls.spawn.mockReturnValueOnce(child).mockImplementationOnce(() => { throw sentinel; });
  await expect(preparePrivateGitSnapshot({ source: root, head: oid, seed: join(root, "seed") })).rejects.toBe(sentinel);
  expect(calls.spawn).toHaveBeenCalledTimes(2);
  expect(calls.spawn.mock.calls.map(call => call[0].includes("pack-objects") ? "produce" : call[0].includes("index-pack") ? "consume" : "other")).toEqual(["produce", "consume"]);
  expect(calls.prepare).not.toHaveBeenCalled(); expect(calls.filtered).not.toHaveBeenCalled();
  expect(calls.kill).toHaveBeenCalledWith(child, { force: true });
});
