import { afterEach, expect, it, vi } from "vitest";
import { usageCommand } from "./usage-command.js";
import { getStateSecretPaths } from "../config/config-file.js";
import { join, sep } from "node:path";
vi.mock("../sandbox/tool-process-identity.js", () => ({ readProcessTable: () => new Map([[process.pid, { pid: process.pid, ppid: 1, startTime: "fixture" }]]) }));
vi.mock("../sandbox/tool-runner-registry.js", () => ({ findToolRunner: () => undefined }));

afterEach(() => { vi.unstubAllEnvs(); });
it("does not open cross-session history from an agent tool child", async () => {
  vi.stubEnv("ATOMIC_AGENT_TOOL_CHILD", "1");
  const readHistory = vi.fn(() => ({ version: 1 as const, days: {} }));
  expect(await usageCommand(["--json"], { readHistory, write: vi.fn(), writeErr: vi.fn() })).toBe(1);
  expect(readHistory).not.toHaveBeenCalled();
});
it.each(["1000000000", "1e100"])("bounds the days window: %s", async days => {
  const readHistory = vi.fn(() => ({ version: 1 as const, days: {} }));
  expect(await usageCommand(["--days", days], { readHistory, write: vi.fn(), writeErr: vi.fn() })).toBe(2);
  expect(readHistory).not.toHaveBeenCalled();
});
it("protects history and its write artifacts through the shared state inventory", () => {
  const stateDir = join(process.cwd(), "test-state");
  const paths = getStateSecretPaths({ stateDir, userConfigFile: join(stateDir, "config.json"), localModelsDataDir: join(stateDir, "models") });
  expect(paths).toContain(join(stateDir, "usage-history.json"));
  expect(paths).toContain(join(stateDir, "usage-history-write") + sep);
});
