/** Simulated, including private input cancellation and late answers. */
import { afterEach, expect, it, vi } from "vitest";
import * as configs from "../config/index.js";
import { dispatchSlashCommand } from "./commands/slash-command-handler.js";
import { createScenarioPrivateInput } from "./scenario-private-input.js";
afterEach(() => vi.restoreAllMocks());
it.each(["list", 'export ordinary "sub/flow città.json"', "save file with spaces città.json", "trust ordinary", "replay ordinary"])("routes /scenario %s only to the human callback", command => {
  vi.spyOn(configs, "getConfig").mockReturnValue({ browser: { scenarios: { enabled: true } } } as configs.AtomicAgentConfig);
  const result = dispatchSlashCommand(`/scenario ${command}`);
  expect(result).toHaveProperty("scenarioCommand", command);
  expect(result).not.toHaveProperty("skillInvocation"); expect(result.actions).toEqual([]);
});
it("keeps answers outside the public snapshot and rejects stale/cancelled answers", async () => {
  const port = createScenarioPrivateInput(), seen: unknown[] = [];
  port.subscribe(() => seen.push(port.snapshot()));
  const abort = new AbortController(), first = port.request({ name: "password", secret: true }, abort.signal), id = port.snapshot()!.id;
  abort.abort(); port.answer(id, "SECRET_SENTINEL"); expect(await first).toBeNull();
  const second = port.request({ name: "city", secret: false }, new AbortController().signal);
  port.answer(id, "SECRET_SENTINEL"); expect(port.snapshot()).not.toBeNull();
  port.answer(port.snapshot()!.id, "SECRET_SENTINEL"); expect(await second).toBe("SECRET_SENTINEL"); expect(port.snapshot()).toBeNull();
  expect(JSON.stringify(seen)).not.toContain("SECRET_SENTINEL");
});
it("drops a late answer after the human input deadline", async () => {
  vi.useFakeTimers();
  try {
    const port = createScenarioPrivateInput(), controller = new AbortController();
    const pending = port.request({ name: "password", secret: true }, controller.signal), id = port.snapshot()!.id;
    setTimeout(() => controller.abort(), 300000); await vi.advanceTimersByTimeAsync(300000);
    port.answer(id, "SECRET_SENTINEL"); expect(await pending).toBeNull(); expect(port.snapshot()).toBeNull();
  } finally { vi.useRealTimers(); }
});
