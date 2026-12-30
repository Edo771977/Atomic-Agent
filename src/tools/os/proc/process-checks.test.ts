import { afterEach, expect, it, vi } from "vitest";
import { ApprovalGate } from "../../../approval/approval-gate.js";
import { windowsProcess } from "../../../native/windows-process.js";
import { runCommand, type CommandResult } from "../../../sandbox/command-runner.js";
import { buildOsProcKillTool } from "./proc-kill.js";
import { osProcListTool } from "./proc-list.js";

vi.mock("../../../sandbox/command-runner.js", () => ({ runCommand: vi.fn() }));
vi.mock("../../../native/windows-process.js", () => ({ windowsProcess: vi.fn() }));
const command = vi.mocked(runCommand);
const native = vi.mocked(windowsProcess);
const row = '"tool,one.exe","42","Console","1","12 K"';
const info = { pidExecutable: "D:\\tools here\\tool,one.exe", pidStartTimeMs: 111 };
const result = (overrides: Partial<CommandResult> = {}): CommandResult => ({
  command: "", args: [], stdout: row, stderr: "", exitCode: 0, signal: null,
  timedOut: false, truncated: false, inputTruncated: false, durationMs: 1, ...overrides,
});
const context = (signal = new AbortController().signal) => ({
  workingDir: process.cwd(), sessionId: "test", stepIndex: 0, signal,
});
const original = Object.getOwnPropertyDescriptor(process, "platform")!;
function setPlatform(value: string) {
  Object.defineProperty(process, "platform", { ...original, value });
}
afterEach(() => {
  Object.defineProperty(process, "platform", original);
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

for (const platform of ["linux", "darwin", "win32"] as const) {
  it.each([null, 0, 1])(`discards timed out ${platform} rows with exit %s`, async exitCode => {
    setPlatform(platform);
    command.mockResolvedValue(result({ exitCode, timedOut: true, truncated: true, stderr: "SENTINEL" }));
    await expect(osProcListTool.run({}, context())).rejects.toThrow(/15 seconds.*retry/i);
  });
  it(`rejects incomplete ${platform} lists before exit status and accepts complete lists`, async () => {
    setPlatform(platform);
    command.mockResolvedValueOnce(result({ truncated: true, exitCode: 1 }))
      .mockResolvedValue(result({ stdout: platform === "win32" ? row : "42 1 usr 0 0 tool" }));
    await expect(osProcListTool.run({}, context())).rejects.toThrow(/incomplete/i);
    expect((await osProcListTool.run({}, context())).details.total).toBe(1);
  });
}
it("prioritizes cancellation", async () => {
  const controller = new AbortController();
  command.mockImplementation(async () => {
    controller.abort(Error("cancelled"));
    return result({ timedOut: true });
  });
  await expect(osProcListTool.run({}, context(controller.signal))).rejects.toThrow("cancelled");
});

async function kill(first: Partial<CommandResult>, second = result(), sent = result(),
  onApproval: () => void = () => {}) {
  setPlatform("win32");
  vi.spyOn(process, "kill").mockImplementation(() => { throw Object.assign(Error(), { code: "ESRCH" }); });
  native.mockReturnValue(info);
  command.mockImplementation(async cmd => cmd.includes("taskkill") ? sent : second)
    .mockResolvedValueOnce(result(first));
  const previews: string[] = [];
  const approvals = new ApprovalGate({ emit(req) {
    previews.push(req.preview ?? "");
    onApproval();
    approvals.resolve({ approvalId: req.approvalId, approved: true });
  } });
  const reply = await buildOsProcKillTool({ approvals, approvalRequired: true }).run({ pid: 42 }, context());
  expect(previews).toHaveLength(1);
  expect(JSON.stringify({ previews, reply })).not.toContain("SENTINEL");
  return { preview: previews[0]!, reply, sent: command.mock.calls.filter(([cmd]) => cmd.includes("taskkill")).length };
}
const absent = "INFORMAZIONI: nessuna attività in esecuzione corrisponde ai criteri specificati.";
it.each([absent, "INFO: No tasks are running which match the specified criteria."])(
  "recognizes localized absence %s", async stdout => {
    expect(await kill({ stdout })).toMatchObject({ preview: expect.stringMatching(/not found/i), sent: 0 });
  });
it.each([{ stdout: row.replace("42", "43") }, { timedOut: true }, { truncated: true },
  { stdout: "SENTINEL" }, { stdout: row + "\n" + row }, { exitCode: 1, stderr: "SENTINEL" }])(
  "allows a single informed decision for unknown identity %j", async first => {
    expect(await kill(first)).toMatchObject({ preview: expect.stringMatching(/identity.*not verified/i), sent: 1 });
  });
it("does not signal a different instance even with the same name", async () => {
  const outcome = await kill({}, result(), result(), () => native.mockReturnValue({ ...info, pidStartTimeMs: 222 }));
  expect(outcome).toMatchObject({ sent: 0, reply: { status: "error", summary: expect.stringMatching(/changed/i) } });
});
it.each([[{ timedOut: true }, /timed out.*retry/i], [{ stdout: absent }, /no longer|not found/i],
  [{ truncated: true }, /verify|verified/i]] as const)("rechecks before signalling %j", async (second, reason) => {
  expect(await kill({}, result(second))).toMatchObject({ sent: 0, reply: { summary: expect.stringMatching(reason) } });
});
it("accepts an unchanged process even when its memory usage changed", async () => {
  expect(await kill({}, result({ stdout: row.replace("12 K", "99 K") }))).toMatchObject({
    preview: expect.stringContaining("tool,one.exe"), sent: 1, reply: { status: "ok" },
  });
});
it("reports unknown outcome for a taskkill timeout even with exit zero", async () => {
  const { reply } = await kill({}, result(), result({ timedOut: true }));
  expect(reply.summary).toMatch(/outcome.*unknown/i);
  expect(reply.summary).not.toMatch(/failed/i);
});

it.each(["linux", "darwin"] as const)("checks the %s start time and sends only to the same instance", async platform => {
  setPlatform(platform);
  const send = vi.spyOn(process, "kill").mockReturnValue(true);
  const line = "42 Tue Dec 29 18:00:00 2026 user /sub folder/test";
  command.mockResolvedValue(result({ stdout: line }));
  const approvals = new ApprovalGate({ emit(req) {
    approvals.resolve({ approvalId: req.approvalId, approved: true });
  } });
  const tool = buildOsProcKillTool({ approvals, approvalRequired: true });
  expect((await tool.run({ pid: 42 }, context())).status).toBe("ok");
  command.mockResolvedValueOnce(result({ stdout: line }))
    .mockResolvedValueOnce(result({ stdout: line.replace("18:", "19:") }));
  expect((await tool.run({ pid: 42 }, context())).status).toBe("error");
  expect(send).toHaveBeenCalledExactlyOnceWith(42, "SIGTERM");
});

it("never rounds a fractional PID down to a process group", async () => {
  const approvals = new ApprovalGate({ emit: vi.fn() });
  await expect(buildOsProcKillTool({ approvals, approvalRequired: true }).run({ pid: 0.5 }, context()))
    .rejects.toThrow(/pid/);
  expect(command).not.toHaveBeenCalled();
});
