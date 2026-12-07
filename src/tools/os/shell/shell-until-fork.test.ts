import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import type { CommandJob, CommandJobExit } from "../../../sandbox/command-job.js";
import { startCommandJob } from "../../../sandbox/command-job.js";
import { ShellJobRegistry } from "./shell-jobs.js";
import { buildOsShellTool } from "./shell.js";
vi.mock("../../../sandbox/command-job.js", async original => ({ ...await original<object>(), startCommandJob: vi.fn() }));

function fakeJob(text = "server ready\n") {
  let done: CommandJobExit | null = null;
  let resolve!: (value: CommandJobExit) => void;
  const listeners = new Set<(text: string, stream: "stdout" | "stderr") => void>();
  const exit = new Promise<CommandJobExit>(r => { resolve = r; });
  const finish = () => { done = { exitCode: 0, signal: null, durationMs: 1 }; resolve(done); };
  const job = {
    command: "node", args: [], pid: 123, startedAt: Date.now(), exit,
    exited: () => done, output: () => ({ stdout: text, stderr: "", truncated: false }),
    waitFor: vi.fn(async () => done ? "exited" as const : "elapsed" as const),
    stop: vi.fn(finish), kill: vi.fn(finish),
    onOutput: (fn: (text: string, stream: "stdout" | "stderr") => void) => { listeners.add(fn); return () => listeners.delete(fn); },
  } satisfies CommandJob;
  return { job, emit: (line: string) => { for (const fn of listeners) fn(line, "stdout"); }, finish };
}

describe("until fork authorization and ownership", () => {
  let jobs: ShellJobRegistry;
  beforeEach(() => { jobs = new ShellJobRegistry(); vi.mocked(startCommandJob).mockReset().mockReturnValue(fakeJob().job); });
  afterEach(() => { jobs.endAll(); });
  const context = (sessionId = "owner") => ({ sessionId, workingDir: process.cwd(), stepIndex: 0, signal: new AbortController().signal });
  function tool(approved = true) {
    const gate = new ApprovalGate({ emit: req => gate.resolve({ approvalId: req.approvalId, approved }) });
    return buildOsShellTool({ approvals: gate, approvalRequired: true, jobs, defaultTimeoutMs: 100 });
  }
  it("returns on a matching line while retaining the authorized kept job", async () => {
    const fake = fakeJob(); vi.mocked(startCommandJob).mockReturnValue(fake.job);
    const result = await tool().run({ cmd: "unit-fixture", until: "ready" }, context());
    expect(result.details).toMatchObject({ matched: true, jobId: 1, keep: true, matchedLine: "server ready" });
    expect(jobs.get("owner", 1)?.job).toBe(fake.job);
    expect(startCommandJob).toHaveBeenCalledOnce();
  });
  it("cannot bypass refusal of the command approval", async () => {
    await expect(tool(false).run({ cmd: "unit-fixture", until: "ready" }, context())).rejects.toThrow("declined"); expect(startCommandJob).not.toHaveBeenCalled();
    expect(jobs.list("owner")).toEqual([]);
  });
  it("does not reveal or retain another chat's job", async () => {
    const fake = fakeJob(); vi.mocked(startCommandJob).mockReturnValue(fake.job);
    await tool().run({ cmd: "unit-fixture", until: "ready" }, context());
    const result = await tool().run({ wait: 1, until: "ready", keep: true }, context("other"));
    expect(result.details).toMatchObject({ unknownJob: true });
    expect(JSON.stringify(result)).not.toContain("server ready");
    expect(jobs.list("other")).toEqual([]);
  });
  it.each(["(", "(a+)+$", "a".repeat(501)])("rejects unsafe patterns before spawn: %s", async until => {
    const result = await tool().run({ cmd: "unit-fixture", until }, context());
    expect(result.status).toBe("error"); expect(startCommandJob).not.toHaveBeenCalled();
  });
  it("collects a matching unterminated last line as an exit, never as running", async () => {
    const fake = fakeJob("build ready"); fake.finish(); vi.mocked(startCommandJob).mockReturnValue(fake.job);
    const result = await tool().run({ cmd: "unit-fixture", until: "ready" }, context());
    expect(result.details).toMatchObject({ exitCode: 0, jobId: 1 });
    expect(result.details.matched).toBeUndefined();
    expect(result.summary).toContain("then exited"); expect(jobs.list("owner")).toEqual([]);
  });
  it("collects an exit with no matching line", async () => {
    const fake = fakeJob("compile failed\n"); fake.finish(); vi.mocked(startCommandJob).mockReturnValue(fake.job);
    const result = await tool().run({ cmd: "unit-fixture", until: "ready" }, context());
    expect(result.summary).toContain("exited without printing a line matching /ready/");
    expect(jobs.list("owner")).toEqual([]);
  });
  it("reports eviction and preserves the lifetime limit", async () => {
    jobs = new ShellJobRegistry({ maxJobs: 1 });
    const first = fakeJob(); const second = fakeJob();
    vi.mocked(startCommandJob).mockReturnValueOnce(first.job).mockReturnValueOnce(second.job);
    const built = tool(); await built.run({ cmd: "unit-fixture", until: "ready" }, context());
    const result = await built.run({ cmd: "unit-fixture", until: "ready" }, context());
    expect(result.details).toMatchObject({ matched: true, jobId: 2 });
    expect(result.summary).toContain("job 1 (unit-fixture) was stopped");
    expect(first.job.stop).toHaveBeenCalledOnce();
  });
  it("watches a later line only once and does not change keep for an invalid wait", async () => {
    const fake = fakeJob(); vi.mocked(startCommandJob).mockReturnValue(fake.job);
    const built = tool(); await built.run({ cmd: "unit-fixture", until: "ready" }, context());
    fake.emit("second ready\n");
    expect((await built.run({ wait: 1, until: "ready" }, context())).details.matchedLine).toBe("second ready");
    const record = jobs.get("owner", 1)!; record.keep = false;
    expect((await built.run({ wait: 1, until: "(bad", keep: true }, context())).status).toBe("error");
    expect(record.keep).toBe(false);
  });
  it("uses the existing job tree stop on session cleanup", async () => {
    const fake = fakeJob(); vi.mocked(startCommandJob).mockReturnValue(fake.job);
    await tool().run({ cmd: "unit-fixture", until: "ready" }, context());
    jobs.endSession("owner"); expect(fake.job.stop).toHaveBeenCalledOnce(); expect(jobs.list("owner")).toEqual([]);
  });

  it("reports a cancelled until start as killed without suggesting wait", async () => {
    const fake = fakeJob(""); const abort = new AbortController();
    const subscribe = fake.job.onOutput;
    fake.job.onOutput = fn => { const off = subscribe(fn); queueMicrotask(() => abort.abort()); return off; };
    vi.mocked(startCommandJob).mockReturnValue(fake.job);
    const result = await tool().run({cmd:"unit-fixture",until:"ready"}, {...context(),signal:abort.signal});
    expect(fake.job.stop).toHaveBeenCalledOnce();
    expect(result.summary).toMatch(/killed|stopped/i);
    expect(result.summary).not.toMatch(/still running|use.*wait|wait.*job/i);
    expect(jobs.list("owner")).toEqual([]);
  });
});
