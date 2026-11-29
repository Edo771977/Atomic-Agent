import { basename } from "node:path";
import { expect, it } from "vitest";
import { readCoreProcessIdentity } from "./core-process-identity.js";

// Native Windows regression: no child_process mocks and the real PowerShell 5.1 probe.
it.skipIf(process.platform !== "win32")("reads the current Windows process identity in less than two seconds", async () => {
  const started = performance.now();
  const identity = await readCoreProcessIdentity(process.pid);
  const elapsed = performance.now() - started;
  expect(identity.pidExecutable).toBe(basename(process.execPath, ".exe").toLowerCase());
  expect(identity.pidStartTimeMs).toBeGreaterThan(0);
  expect(Math.abs(identity.pidStartTimeMs! - (Date.now() - process.uptime() * 1000))).toBeLessThan(1000);
  expect(elapsed).toBeLessThan(2000);
}, 5000);
