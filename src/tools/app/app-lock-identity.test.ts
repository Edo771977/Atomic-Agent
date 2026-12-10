import { expect, it, vi } from "vitest";
import { readAppLockIdentity, appLockProbeEnvironment, appLockProvenance } from "./app-lock-identity.js";
it("reads a stable native host and boot identity without relying on a PID", async () => {
  const first = await readAppLockIdentity(), second = await readAppLockIdentity();
  expect(first).toEqual(second); expect(first.host.length).toBeGreaterThan(0);
  if (first.bootId !== null) expect(first.host).toContain("/");
}, 15000);

it("keeps probe credentials and user module paths out of the OS identity command", () => {
  vi.stubEnv("OPENAI_API_KEY", "InertAgentCredential9m"); vi.stubEnv("PSModulePath", "C:/project with spaces/untrusted modules");
  try { const env = appLockProbeEnvironment(); expect(env).not.toHaveProperty("OPENAI_API_KEY"); expect(JSON.stringify(env)).not.toContain("untrusted modules"); }
  finally { vi.unstubAllEnvs(); }
});

it("keeps Linux hosts without machine-id usable through unknown-identity recovery", async () => {
  const identity = await readAppLockIdentity({platform:"linux",readFile:async path=> { if(path==="/etc/machine-id")throw Object.assign(Error("fixture missing"),{code:"ENOENT"});return "11111111-1111-4111-8111-111111111111"; }});
  expect(identity.bootId).toBeNull(); expect(identity.host.length).toBeGreaterThan(0);
});
it("compares only machine IDs and treats derived boot changes as unverified",()=>{
  const current={host:"DHCP-new/11111111111111111111111111111111",bootId:"11111111-1111-4111-8111-111111111111"};
  expect(appLockProvenance("DHCP-old/11111111111111111111111111111111",current.bootId,current,"darwin")).toBe("same-boot");
  for(const platform of ["win32","darwin"] as const)expect(appLockProvenance(current.host,"22222222-2222-4222-8222-222222222222",current,platform)).toBe("unknown");
  expect(appLockProvenance(current.host,"22222222-2222-4222-8222-222222222222",current,"linux")).toBe("prior-linux-boot");
});
