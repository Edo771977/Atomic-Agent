import { afterEach, expect, it, vi } from "vitest";
import * as filtered from "./command-job-spawn.js";
import * as attested from "./spawn-attested-command.js";
import { runCommand } from "./command-runner.js";
import { runSandboxGit, spawnSandboxGit } from "./sandbox-git.js";
import * as sandbox from "./os-sandbox.js";
import { markAgentToolChild } from "./command-env.js";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
it("keeps marked generic commands on filtered spawn, reserving attestation for a private cache", async () => {
  const sentinel = Error("inert launch captured");
  const ordinary = vi.spyOn(filtered, "spawnWithFilter").mockImplementation(() => { throw sentinel; });
  const trusted = vi.spyOn(attested, "spawnAttestedCommand").mockImplementation(() => { throw sentinel; });
  const options = { cwd: process.cwd(), env: markAgentToolChild({}) };
  await expect(runCommand("fixture", [], options)).rejects.toBe(sentinel);
  expect(ordinary).toHaveBeenCalledOnce(); expect(trusted).not.toHaveBeenCalled();
  ordinary.mockClear();
  await expect(runCommand("fixture", [], { ...options, privateCache: { path: "inert-captured-lease", dev: "1", ino: "2" } })).rejects.toBe(sentinel);
  expect(ordinary).not.toHaveBeenCalled(); expect(trusted).toHaveBeenCalledOnce();
});
it("retains attestation for sandboxed Git on Linux without a host lease, keeping off mode ordinary", async () => {
  const sentinel = Error("inert launch captured");
  const ordinary = vi.spyOn(filtered, "spawnWithFilter").mockImplementation(() => { throw sentinel; });
  const trusted = vi.spyOn(attested, "spawnAttestedCommand").mockImplementation(() => { throw sentinel; });
  vi.spyOn(sandbox, "wrapWithOsSandbox").mockReturnValue({ ok: true, command: "fixture", args: [] });
  vi.spyOn(sandbox, "prepareOsSandboxEnv").mockReturnValue({ env: {} });
  vi.stubEnv("ATOMIC_AGENT_SANDBOX", "workspace");
  await expect(runSandboxGit(["status"], { cwd: process.cwd(), env: {} })).rejects.toBe(sentinel);
  expect(trusted).toHaveBeenCalledOnce(); expect(ordinary).not.toHaveBeenCalled();
  trusted.mockClear();
  expect(() => spawnSandboxGit(["pack-objects", "--stdout"], process.cwd(), { env: {} })).toThrow(sentinel);
  expect(trusted).toHaveBeenCalledOnce(); expect(ordinary).not.toHaveBeenCalled();
  trusted.mockClear(); vi.stubEnv("ATOMIC_AGENT_SANDBOX", "off");
  await expect(runSandboxGit(["status"], { cwd: process.cwd(), env: {} })).rejects.toBe(sentinel);
  expect(ordinary).toHaveBeenCalledOnce(); expect(trusted).not.toHaveBeenCalled();
});
