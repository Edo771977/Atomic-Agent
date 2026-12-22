import { expect, it, vi } from "vitest";
import { runSeries } from "./run-windows-scenario-series.js";

it("requires explicit Windows replay opt-in before launching Vitest", async () => {
  const start = vi.fn();
  for (const [platform, flag] of [["win32", undefined], ["win32", "0"], ["linux", "1"]] as const) {
    await expect(runSeries(platform, flag, [], start)).rejects.toThrow("ATOMIC_AGENT_SCENARIO_REPLAY_E2E");
  }
  expect(start).not.toHaveBeenCalled();
});

it("runs the whole file by default without changing test deadlines", async () => {
  const start = vi.fn(async () => 0);
  expect(await runSeries("win32", "1", [], start)).toBe(0);
  expect(start.mock.calls).toEqual([[["run", "src/runtime/scenario-consumer-e2e.test.ts"]]]);
});

it("waits for exit and preserves every series and any failure", async () => {
  const events: string[] = [];
  const result = await runSeries("win32", "1", ["check", "value", "value"], async args => {
    const filter = args.at(-1)!;
    events.push(filter);
    await Promise.resolve();
    events.push("exit");
    return filter === "check" ? 1 : 0;
  });
  expect(events).toEqual(["check", "exit", "value", "exit", "value", "exit"]);
  expect(result).toBe(1);
});
