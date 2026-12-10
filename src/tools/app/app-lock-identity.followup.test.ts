import { expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ label: "ordinary" }));
vi.mock("node:os", async original => ({ ...await original<typeof import("node:os")>(), hostname: () => fixture.label }));
import { appLockProvenance, readAppLockIdentity } from "./app-lock-identity.js";
const boot = "11111111-1111-4111-8111-111111111111", machine = "1".repeat(32);
it.each(["", "x".repeat(223), "x".repeat(1024)])("keeps valid machine identity usable with hostname %s", async label => {
  fixture.label = label;
  const identity = await readAppLockIdentity({ platform: "linux", readFile: async path => path.includes("boot_id") ? boot : machine });
  expect(identity.host.length).toBeGreaterThan(0); expect(identity.host.length).toBeLessThanOrEqual(255);
  expect(appLockProvenance("ordinary/" + machine, boot, identity, "linux")).toBe("same-boot");
});
it("keeps PowerShell stderr content out of identity but records a fixed recovery reason", async () => {
  fixture.label = "ordinary";
  const identity = await readAppLockIdentity({ platform: "win32", probe: async () => ({ stdout: JSON.stringify({ machineId: boot, bootId: "2026-12-10T00:00:00Z" }), stderr: "PRIVATE_POWERSHELL_STDERR_SENTINEL" }) } as never);
  expect(identity.bootId).toBeNull();
  expect(identity).toHaveProperty("unavailableReason", "native identity probe wrote to stderr");
  expect(JSON.stringify(identity)).not.toContain("PRIVATE_POWERSHELL_STDERR_SENTINEL");
});
