import { spawnSync } from "node:child_process";
vi.mock("node:child_process", () => ({ spawnSync: vi.fn(() => ({ status: 0 })) }));
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- plain .mjs script without declarations
import { coreDirectories, criticalFiles, deferredFiles, externalCriticalFiles, supplementalFiles, scopeDrift, supplementalDrift, quarantinedGateFiles } from "./run-windows-core-tests.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const scratch = mkdtempSync(join(tmpdir(), "windows-core-scope-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("Windows core gate scope", () => {
  it("keeps night 9 diagnostic text as a whole-file critical check", () => {
    const file = "src/tools/os/fs/lsp/lsp-diagnostic-text-regression.test.ts";
    expect(criticalFiles).toContain(file); expect(externalCriticalFiles).toContain(file);
    expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
  });
  it("keeps night 9 LSP text admission as a whole-file critical check", () => {
    const file = "src/tools/os/fs/lsp/lsp-read-text-regression.test.ts";
    expect(criticalFiles).toContain(file); expect(externalCriticalFiles).toContain(file);
    expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
  });
  it("runs the runtime CLI barrier, consent channel and real Job Object regressions", () => {
    for (const file of ["src/cli/runtime-tool-boundary.test.ts", "src/http/tool-consent-channel.test.ts", "src/sandbox/tool-runner-registry.test.ts", "src/sandbox/tool-runner.test.ts", "src/sandbox/tool-runner-lifetime.test.ts", "src/sandbox/tool-runner-entry.test.ts"]) expect(externalCriticalFiles).toContain(file);
  });
  it("classifies every test file in its directories as critical or deferred", () => {
    for (const file of ["src/tools/browser/scenario-store.test.ts", "src/tools/browser/scenario-store-screen-contract.test.ts"]) {
      expect(criticalFiles).toContain(file); expect(externalCriticalFiles).toContain(file);
      expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
    }
    expect(scopeDrift(root)).toEqual({ unclassified: [], missing: [], overlapping: [] });
  });

  it("keeps critical tests inside the scanned directories or explicit runtime seam list", () => {
    expect(externalCriticalFiles).toContain("src/local-llm/core/core-process-identity-windows.test.ts");
    for (const file of ["src/sandbox/sandbox-cache-scavenger.test.ts", "src/sandbox/sandbox-cache-users.test.ts"]) {
      expect(criticalFiles).toContain(file); expect(externalCriticalFiles).toContain(file);
      expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
    }
    for (const path of criticalFiles as string[]) {
      expect((coreDirectories as string[]).some((dir) => path.startsWith(`${dir}/`)) || (externalCriticalFiles as string[]).includes(path), path).toBe(true);
    }
    for (const path of externalCriticalFiles as string[]) expect((criticalFiles as string[]).includes(path), path).toBe(true);
    expect((deferredFiles as string[]).length).toBeGreaterThan(0);
  });

  it("keeps night 9 spawn and private Git regressions as whole-file critical checks", () => {
    for (const file of ["src/tools/fusion/private-git-launch.test.ts", "src/sandbox/command-runner-routing.test.ts"]) {
      expect(criticalFiles).toContain(file);
      expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
    }
    for (const file of ["src/llm/provider/subscription-cli/spawn-einval.test.ts", "src/llm/provider/subscription-cli/windows-wiring.test.ts"]) expect(supplementalFiles).toContain(file);
  });
  it("reports a new unlisted test file and a stale listed one", () => {
    const fake = join(scratch, "drift");
    for (const path of [...(criticalFiles as string[]).slice(1), ...(deferredFiles as string[]), "src/tools/fusion/brand-new.test.ts"]) {
      mkdirSync(dirname(join(fake, path)), { recursive: true });
      writeFileSync(join(fake, path), "");
    }
    expect(scopeDrift(fake)).toEqual({
      unclassified: ["src/tools/fusion/brand-new.test.ts"],
      missing: [(criticalFiles as string[])[0]],
      overlapping: [],
    });
  });

  it("validates the additional whole-file Windows regressions", () => {
    expect(supplementalFiles).toContain("src/tasks/task-store-open-failure.test.ts");
    expect(supplementalFiles).toContain("src/tools/os/shell/node-check-notice.test.ts");
    // Issue #98: the --allow-command / unavailable-approval tests of #95/#96, made portable.
    for (const file of [
      "src/cli/run-agent-approval.test.ts",
      "src/cli/run-allowed-command.test.ts",
      "src/cli/run-allowed-executable.test.ts",
      "src/tools/os/shell/shell-pinned-exec.test.ts",
      "src/approval/unavailable-in-turn.test.ts",
      // Issue #102: the real CLI's exit and pipe close, and a Core it starts.
      "src/cli/run-stdin-closed.test.ts",
      "src/local-llm/core/core-detached-handles.test.ts",
    ]) expect(supplementalFiles).toContain(file);
    expect(supplementalDrift(root)).toEqual({ missing: [], duplicated: [], insideCore: [] });
    expect(supplementalDrift(root, ["src/missing.test.ts", "src/missing.test.ts", criticalFiles[0]])).toEqual({
      missing: ["src/missing.test.ts"],
      duplicated: ["src/missing.test.ts"],
      insideCore: [criticalFiles[0]],
    });
  });

  it("W40.2a R7 exports throughput tests as critical, never deferred or supplemental", () => {
    const path = "src/tools/fusion/leg-speed.test.ts";
    expect(criticalFiles).toContain(path);
    expect(deferredFiles).not.toContain(path);
    expect(supplementalFiles).not.toContain(path);
  });

  it("W40.2a R7 passes the whole throughput file to the actual gate subprocess", async () => {
    const previous = process.argv[1];
    vi.mocked(spawnSync).mockClear();
    try {
      process.argv[1] = join(root, "scripts", "run-windows-core-tests.mjs");
      vi.resetModules();
      // Execute the real entry point; intercept only the two Vitest processes.
      // @ts-expect-error -- plain .mjs script without declarations
      await import("./run-windows-core-tests.mjs");
      expect(spawnSync).toHaveBeenCalledTimes(2);
      const args = vi.mocked(spawnSync).mock.calls[0]?.[1];
      expect(args).toContain("src/tools/fusion/leg-speed.test.ts");
      expect(args).toContain("--maxWorkers=1");
    } finally {
      if (previous === undefined) delete process.argv[1];
      else process.argv[1] = previous;
    }
  });

  it("keeps night 9 local app guards as whole-file critical checks", () => {
    for (const file of ["src/tools/app/app-format.test.ts", "src/tools/app/app-reader.test.ts", "src/tools/app/app-name-display.test.ts"]) {
      expect(criticalFiles).toContain(file); expect(externalCriticalFiles).toContain(file);
      expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
    }
  });
  it("rejects quarantine of either a core or an additional regression", () => {
    expect(quarantinedGateFiles([
      { path: criticalFiles[0], status: "quarantined" },
      { path: supplementalFiles[0], status: "quarantined" },
      { path: supplementalFiles[1], status: "released" },
      { path: "src/unrelated.test.ts", status: "quarantined" },
    ])).toEqual([criticalFiles[0], supplementalFiles[0]]);
  });
});

it("keeps app mutation security regressions whole-file critical", () => {
  const file = "src/tools/app/app-writer.test.ts";
  expect(criticalFiles).toContain(file); expect(externalCriticalFiles).toContain(file);
  expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
});

it("keeps inert patch-plan identity regressions whole-file critical", () => {
  const file = "src/tools/os/fs/fs-patch-plan-approval.test.ts";
  expect(criticalFiles).toContain(file); expect(externalCriticalFiles).toContain(file);
  expect(deferredFiles).not.toContain(file); expect(supplementalFiles).not.toContain(file);
});

it("keeps all Windows UIA reader tests as whole-file critical native gate checks", () => {
  for (const file of ["screen-windows-adapter", "screen-windows-uia", "screen-windows-uia-tree", "screen-windows-native"]) {
    const path = `src/tools/os/screen/${file}.test.ts`;
    expect(criticalFiles).toContain(path); expect(externalCriticalFiles).toContain(path);
    expect(deferredFiles).not.toContain(path); expect(supplementalFiles).not.toContain(path);
  }
});
