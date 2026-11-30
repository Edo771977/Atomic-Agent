import { afterEach, expect, it, vi } from "vitest";
import { powershellPath } from "./tool-windows-job.js";
afterEach(() => vi.unstubAllEnvs());
it("cannot select the identity probe by poisoning the child's SystemRoot or PATH", () => {
  vi.stubEnv("SystemRoot", "C:\\workspace\\forged-windows"); vi.stubEnv("windir", "C:\\workspace\\forged-windows");
  vi.stubEnv("PATH", "C:\\workspace");
  expect(powershellPath().replace(/\\/g, "/")).toBe("C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe");
});
