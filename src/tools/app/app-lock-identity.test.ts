import { expect, it, vi } from "vitest";
import { readAppLockIdentity, appLockProbeEnvironment } from "./app-lock-identity.js";
it("reads a stable native host and boot identity without relying on a PID", async () => {
  const first = await readAppLockIdentity(), second = await readAppLockIdentity();
  expect(first).toEqual(second); expect(first.host).toContain("/"); expect(first.bootId).toBeTruthy();
}, 15000);

it("keeps probe credentials and user module paths out of the OS identity command", () => {
  vi.stubEnv("OPENAI_API_KEY", "InertAgentCredential9m"); vi.stubEnv("PSModulePath", "C:/project with spaces/untrusted modules");
  try { const env = appLockProbeEnvironment(); expect(env).not.toHaveProperty("OPENAI_API_KEY"); expect(JSON.stringify(env)).not.toContain("untrusted modules"); }
  finally { vi.unstubAllEnvs(); }
});
