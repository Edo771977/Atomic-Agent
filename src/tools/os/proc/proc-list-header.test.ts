import { describe, it, expect, vi } from "vitest";
import { runCommand } from "../../../sandbox/command-runner.js";
import type { ToolContext } from "../../tool-registry.js";
import { osProcListTool } from "./proc-list.js";

vi.mock("../../../sandbox/command-runner.js", () => ({ runCommand: vi.fn() }));

function makeCtx(): ToolContext {
  return {
    workingDir: process.cwd(),
    sessionId: "test",
    stepIndex: 0,
    signal: new AbortController().signal,
  };
}

describe("os.proc.list", () => {
  // `formatTable`'s `PID PPID USER CPU% MEM% COMMAND` row is line 1,
  // so the compressor's default 12-line tail drops the column header
  // and every row but the last twelve — of which the 385-char
  // head-slice then keeps about five. `listingResultCaps` budgets the
  // rows the call actually returns.
  it("keeps the column header and rows past the old 12-line tail", async () => {
    // A small container may run fewer than thirteen processes. Exercise
    // the real platform parser, listing caps and renderer on a fixed table.
    const windows = process.platform === "win32";
    const stdout = Array.from({ length: 100 }, (_, i) => windows
      ? `"worker ${i}.exe","${1000 + i}","Console","1","1,234 K"`
      : `${1000 + i} 1 test 0.1 0.2 worker ${i}`).join(windows ? "\r\n" : "\n");
    vi.mocked(runCommand).mockImplementationOnce(async (command, args) => {
      expect(command).toBe(windows ? "tasklist" : "ps");
      expect(args).toEqual(windows ? ["/FO", "CSV", "/NH"] : ["-eo", "pid=,ppid=,user=,pcpu=,pmem=,comm="]);
      return { command, args: [...args], stdout, stderr: "", exitCode: 0, signal: null,
        durationMs: 1, timedOut: false, truncated: false, inputTruncated: false };
    });
    const result = await osProcListTool.run({ limit: 100 }, makeCtx());
    const returned = result.details.returned as number;
    expect(returned).toBe(100);
    expect(returned).toBeGreaterThan(12);

    const lines = result.summary.split("\n");
    expect(lines[0]).toMatch(/^PID\s+PPID\s+USER\s+CPU%\s+MEM%\s+COMMAND$/);
    expect(result.summary.length).toBeGreaterThan(385);
    // Rows the old tail would have cut: the 13th row counted from the
    // top is outside the last twelve of a 100-row table. Match the row
    // start, so a PID cannot be satisfied by a PPID column or by a run
    // of digits inside a command path.
    const processes = result.details.processes as { pid: number }[];
    expect(lines.length).toBeGreaterThan(13);
    const startsWithPid = (pid: number) =>
      lines.some((l) => new RegExp(`^${pid}\\s`).test(l));
    expect(startsWithPid(processes[0]!.pid)).toBe(true);
    expect(startsWithPid(processes[12]!.pid)).toBe(true);
    // The full parsed list includes the last row, the 4,000-char
    // summary can only fit a prefix of this table.
    expect(processes[99]!.pid).toBe(1099);
    expect(result.truncated).toBe(true);
    expect(result.summary).toContain("[truncated]");
  });
});
