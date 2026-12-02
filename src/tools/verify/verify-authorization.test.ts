import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runChecks, runVerify } from "./run-verify.js";
import { runCommandKind } from "./run-command-kind.js";
vi.mock("./run-service-kind.js", () => ({ runServiceKind: vi.fn(async () => { throw new Error("executor should have been refused"); }) }));
vi.mock("./run-page-kind.js", () => ({ runPageKind: vi.fn(async () => { throw new Error("executor should have been refused"); }), defaultBrowserLauncher: vi.fn() }));
vi.mock("./run-command-kind.js", () => ({ runCommandKind: vi.fn(async () => ({ commandLine: "fixture", exitCode: 0, signal: null, timedOut: false, aborted: false, stdout: "", stderr: "", stdoutTail: "", stderrTail: "", durationMs: 0 })) }));
const workingDir = resolve("verification-source-fixture");
const dir = resolve("verification-copy-fixture");
const ctx = () => ({ workingDir, signal: new AbortController().signal, workspace: async () => ({ dir, isolated: true, method: "copy" as const, cleanup: async () => {} }) });
beforeEach(() => vi.clearAllMocks());

describe("verification programmatic pre-execution policy", () => {
  it("refuses a hardline command in runChecks without reaching the executor", async () => {
    const result = await runChecks([{ kind: "command", cmd: "rm", args: ["-rf", "~"] }], ctx());
    expect(result.ok).toBe(false);
    expect(result.results[0]?.error).toMatch(/shell guard.*hardline/);
    expect(runCommandKind).not.toHaveBeenCalled();
  });

  it("refuses a hardline service or page start without launching anything", async () => {
    for (const kind of ["service", "page"]) {
      const result = await runVerify({ kind, start: { cmd: "rm", args: ["-rf", "~"] }, ready: { port: 3000 }, url: "http://127.0.0.1:3000" }, ctx());
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/shell guard.*hardline/);
    }
    expect(runCommandKind).not.toHaveBeenCalled();
  });

  it("cancellation before preparation starts no executor", async () => {
    const controller = new AbortController(); controller.abort();
    const workspace = vi.fn();
    const result = await runVerify({ kind: "command", cmd: "node", args: ["safe.js"] }, { ...ctx(), signal: controller.signal, workspace });
    expect(result.errorCode).toBe("cancelled"); expect(workspace).not.toHaveBeenCalled(); expect(runCommandKind).not.toHaveBeenCalled();
  });
});


describe("verification environment and lifecycle", () => {
  it("classifies command-defining git environment as dangerous", async () => {
    const { guardVerifyRun } = await import("./verify-run-guard.js");
    const { parseVerifyRunArgs } = await import("./verify-run-args.js");
    const guard = guardVerifyRun(parseVerifyRunArgs({ kind: "command", cmd: "git", args: ["status"], env: { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: "fixture-program" } }), workingDir);
    expect(guard.dangerous[0]?.verdict.rule).toMatch(/^dangerous\./);
  });
  it("applies injected live operator policy to the actual rebased command", async () => {
    const result = await runVerify({ kind: "command", cmd: "git", args: ["push"] }, { ...ctx(), shellPolicy: { isGitRemoteSyncEnabled: () => false } });
    expect(result.ok).toBe(false); expect(result.error).toContain("policy.git_remote_sync_off"); expect(runCommandKind).not.toHaveBeenCalled();
  });
});

describe("verifyPlainCommand on the approval request (issue #95)", () => {
  it("requests one-shot consent for a synthetic credential path without granting CLI mutation credit", async () => {
    const { authorizeVerifyBatch } = await import("./verify-authorization.js");
    const { ApprovalGate } = await import("../../approval/approval-gate.js");
    const { VERIFY_TOOL_EXECUTION } = await import("../../approval/tool-execution-context.js");
    const seen: boolean[] = [];
    const gate = new ApprovalGate({ level: 5, emit: request => {
      seen.push(request.askEveryLevel === true && request.oneShot === true);
      gate.resolve({ approvalId: request.approvalId, approved: true });
    } });
    const [admitted] = await authorizeVerifyBatch([
      { kind: "command", cmd: "cat", args: ["/home/fixture/.ssh/synthetic-fixture-key"] },
    ], { approvals: gate, approvalRequired: true }, {
      sessionId: "review", workingDir, stepIndex: 0, signal: new AbortController().signal,
    } as never);
    expect(seen).toEqual([true]);
    expect(Reflect.get(admitted!, VERIFY_TOOL_EXECUTION).explicitCredits).toBe(0);
  });
  const ask = async (spec: Record<string, unknown>) => {
    const { authorizeVerifyBatch } = await import("./verify-authorization.js");
    const seen: Record<string, unknown>[] = [];
    const approvals = { request: async (req: Record<string, unknown>) => { seen.push(req); return { approvalId: "x", approved: true }; } };
    await authorizeVerifyBatch([spec], { approvals: approvals as never, approvalRequired: true }, { sessionId: "s", workingDir, stepIndex: 0, signal: new AbortController().signal } as never);
    return seen[0]!;
  };
  it("marks one direct command with no env and no (or an empty) stdin, and nothing else", async () => {
    expect((await ask({ kind: "command", cmd: "node", args: ["--test", "sales.test.cjs"] })).verifyPlainCommand).toBe(true);
    expect((await ask({ kind: "command", cmd: "node", args: ["--test"], env: { NODE_OPTIONS: "--require ./x.cjs" } })).verifyPlainCommand).toBeUndefined();
    expect((await ask({ kind: "command", cmd: "node", args: ["-"], stdin: "console.log(1)" })).verifyPlainCommand).toBeUndefined();
    // Any stdin at all, not only a script: what it feeds the command is not in its words.
    expect((await ask({ kind: "command", cmd: "node", args: ["--test"], stdin: "plain data, not a script" })).verifyPlainCommand).toBeUndefined();
    expect((await ask({ kind: "command", cmd: "sort", args: ["-r"], stdin: "b\\na" })).verifyPlainCommand).toBeUndefined();
    expect((await ask({ kind: "command", cmd: "node", args: ["--test"], stdin: "" })).verifyPlainCommand).toBe(true);
  });
});

describe("a host's pinned exec on a verify.run check (issue #95)", () => {
  it("replaces the approved spec's program with the pinned file, and only for a plain check whose argv it equals", async () => {
    const { authorizeVerifyBatch } = await import("./verify-authorization.js");
    const real = realpathSync.native(mkdtempSync(join(tmpdir(), "aa-verify-pin-")));
    const run = async (spec: Record<string, unknown>, argv: string[]) => {
      const approvals = { request: async () => ({ approvalId: "x", approved: true, pinnedExec: { file: process.execPath, argv, cwd: real, path: "/usr/bin" } }) };
      return (await authorizeVerifyBatch([spec], { approvals: approvals as never, approvalRequired: true }, { sessionId: "s", workingDir: real, stepIndex: 0, signal: new AbortController().signal } as never))[0]!;
    };
    expect(await run({ kind: "command", cmd: "node", args: ["--test"] }, ["node", "--test"])).toMatchObject({ cmd: process.execPath, args: ["--test"], env: { PATH: "/usr/bin" } });
    // A pin for other words, or for a check that is not plain, refuses rather than running unpinned.
    await expect(run({ kind: "command", cmd: "node", args: ["--test"] }, ["node", "--other"])).rejects.toThrow(/does not cover this call/);
    await expect(run({ kind: "command", cmd: "node", args: ["--test"], env: { A: "1" } }, ["node", "--test"])).rejects.toThrow(/does not cover this call/);
  });
});

describe("a pinned verify.run check run in a private copy (issue #95)", () => {
  it("keeps the spec's own copy-relative args and swaps only the program", async () => {
    const { authorizeVerifyBatch } = await import("./verify-authorization.js");
    const project = realpathSync.native(mkdtempSync(join(tmpdir(), "aa-verify-project-")));
    const copy = realpathSync.native(mkdtempSync(join(tmpdir(), "aa-verify-copy-")));
    const seen: Record<string, unknown>[] = [];
    const approvals = {
      request: async (req: Record<string, unknown>) => {
        seen.push(req);
        return { approvalId: "x", approved: true, pinnedExec: { file: process.execPath, argv: req.commandArgv as string[], cwd: project, path: "/usr/bin" } };
      },
    };
    const [approved] = await authorizeVerifyBatch(
      [{ kind: "command", cmd: "node", args: ["--test", `${copy}/a.test.js`] }],
      { approvals: approvals as never, approvalRequired: true },
      { sessionId: "s", workingDir: copy, ruleWorkdir: project, stepIndex: 0, signal: new AbortController().signal } as never,
    );
    // The person (and --allow-command) saw the project's path …
    expect(seen[0]!.commandArgv).toEqual(["node", "--test", `${project}/a.test.js`]);
    // … but the check still runs against the copy.
    expect(approved).toMatchObject({ cmd: process.execPath, args: ["--test", `${copy}/a.test.js`] });
  });
});

it("holds curl query data in a verification command before execution", async () => {
  const { authorizeVerifyBatch } = await import("./verify-authorization.js");
  const categories: string[] = [];
  const approvals = {
    request: async (request: { category: string }) => {
      categories.push(request.category);
      return { approvalId: "fixture", approved: request.category !== "http_write" };
    },
  };
  await expect(authorizeVerifyBatch(
    [{ kind: "command", cmd: "curl", args: ["-G", "--data", "@query.txt", "docs.example"] }],
    { approvals: approvals as never, approvalRequired: true },
    { sessionId: "s", workingDir, stepIndex: 0, signal: new AbortController().signal },
  )).rejects.toMatchObject({ name: "ApprovalDeniedError" });
  expect(categories).toContain("http_write");
});

it("uses an exact host pin for verify URL consent in strict mode", async () => {
  const { authorizeVerifyBatch } = await import("./verify-authorization.js");
  const cwd = realpathSync.native(tmpdir());
  const argv = ["curl", "https://docs.example/"];
  const requested: string[] = [];
  const approvals = {
    request: async (request: { category: string }) => {
      requested.push(request.category);
      return request.category === "shell"
        ? { approvalId: "fixture", approved: true, pinnedExec: { file: process.execPath, argv, cwd, path: "/usr/bin" } }
        : { approvalId: "fixture", approved: false };
    },
  };
  const result = await authorizeVerifyBatch(
    [{ kind: "command", cmd: argv[0], args: argv.slice(1) }],
    { approvals: approvals as never, approvalRequired: true, urlDataGuard: "strict" },
    { sessionId: "s", workingDir: cwd, stepIndex: 0, signal: new AbortController().signal },
  );
  expect(requested).toEqual(["shell"]);
  expect(result[0]?.cmd).toBe(process.execPath);
});
