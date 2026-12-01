import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { readProcessTable } from "./tool-process-identity.js";
import { findToolRunner } from "./tool-runner-registry.js";
import { captureUsageOperatorContext, canReadGlobalUsage } from "./usage-operator-context.js";
import { usageCommand } from "../cli/usage-command.js";
import { runUsageHistoryCommand } from "../tui/commands/usage-history-command.js";

vi.mock("./tool-process-identity.js", () => ({ readProcessTable: vi.fn() }));
vi.mock("./tool-runner-registry.js", () => ({ findToolRunner: vi.fn() }));
const table = (startTime = "birth-A") => new Map([[process.pid, { pid: process.pid, ppid: 1, startTime }]]);
beforeEach(() => { vi.mocked(readProcessTable).mockReset().mockReturnValue(table()); vi.mocked(findToolRunner).mockReset().mockReturnValue(undefined); });
afterEach(() => vi.unstubAllEnvs());

it("accepts only its opaque process-bound context and rejects clones, JSON and absent provenance", () => {
  const context = captureUsageOperatorContext();
  expect(canReadGlobalUsage(context)).toBe(true);
  for (const fake of [undefined, null, {}, { allowed: true, owner: true }, { ...context }, Object.create(context), JSON.parse(JSON.stringify(context))]) {
    expect(canReadGlobalUsage(fake)).toBe(false);
  }
  vi.mocked(readProcessTable).mockReturnValue(table("birth-B"));
  expect(canReadGlobalUsage(context)).toBe(false);
});

it("rechecks OS provenance on later opens and refresh; a denied admission cannot become a permit", () => {
  const context = captureUsageOperatorContext();
  vi.mocked(findToolRunner).mockImplementation(() => { throw new Error("probe unavailable"); });
  expect(canReadGlobalUsage(context)).toBe(false);
  const denied = captureUsageOperatorContext();
  vi.mocked(findToolRunner).mockReturnValue(undefined);
  expect(canReadGlobalUsage(denied)).toBe(false);
  vi.mocked(readProcessTable).mockReturnValue(new Map());
  expect(canReadGlobalUsage(context)).toBe(false);
});

it("refuses an indeterminate probe before any global CLI/TUI history or projection reads", async () => {
  const context = captureUsageOperatorContext();
  vi.mocked(readProcessTable).mockImplementation(() => { throw new Error("indeterminate process snapshot"); });
  const readHistory = vi.fn(() => ({ version: 2 as const, days: {} }));
  const today = vi.fn(() => "2026-12-01"); const providers = vi.fn(() => ({ providers: [] })); const dispatch = vi.fn();
  const deps = { operatorContext: context, readHistory, today, providers };
  expect(await usageCommand(["--all", "--json"], { ...deps, write: vi.fn(), writeErr: vi.fn() })).toBe(1);
  runUsageHistoryCommand("--all --json", dispatch, deps);
  expect(dispatch).toHaveBeenCalledWith({ type: "system_message", text: expect.stringContaining("operator-only") });
  for (const read of [readHistory, today, providers]) expect(read).not.toHaveBeenCalled();
});
