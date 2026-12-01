import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error -- plain .mjs script without declarations
import { coreDirectories, criticalFiles, deferredFiles, externalCriticalFiles, supplementalFiles, scopeDrift, supplementalDrift, quarantinedGateFiles, windowsGateSuites } from "./run-windows-core-tests.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const scratch = mkdtempSync(join(tmpdir(), "windows-core-scope-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("Windows core gate scope", () => {
  it("keeps the complete gate and provides a separate whole-file catalog diagnostic", () => {
    const complete = windowsGateSuites([], []);
    expect(complete).toHaveLength(2);
    for (const file of [...criticalFiles, ...supplementalFiles]) expect(complete[0]).toContain(file);
    expect(complete[1]).toEqual(["run", "--config", "eval-agents/vitest.hermetic.config.ts"]);
    expect(windowsGateSuites([], ["--catalog-only"])).toEqual([["run", "src/runtime/composition/runtime-tool-catalog.test.ts"]]);
    expect(() => windowsGateSuites([], ["--unknown"])).toThrow(/unsupported/i);
  });
  it("runs the runtime CLI barrier, consent channel and real Job Object regressions", () => {
    for (const file of ["src/cli/runtime-tool-boundary.test.ts", "src/http/tool-consent-channel.test.ts", "src/sandbox/tool-runner-registry.test.ts", "src/sandbox/tool-runner.test.ts"]) expect(externalCriticalFiles).toContain(file);
  });
  it("classifies every test file in its directories as critical or deferred", () => {
    expect(scopeDrift(root)).toEqual({ unclassified: [], missing: [], overlapping: [] });
  });

  it("keeps critical tests inside the scanned directories or explicit runtime seam list", () => {
    expect(externalCriticalFiles).toContain("src/local-llm/core/core-process-identity-windows.test.ts");
    for (const path of criticalFiles as string[]) {
      expect((coreDirectories as string[]).some((dir) => path.startsWith(`${dir}/`)) || (externalCriticalFiles as string[]).includes(path), path).toBe(true);
    }
    for (const path of externalCriticalFiles as string[]) expect((criticalFiles as string[]).includes(path), path).toBe(true);
    expect((deferredFiles as string[]).length).toBeGreaterThan(0);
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

  it("rejects quarantine of either a core or an additional regression", () => {
    expect(quarantinedGateFiles([
      { path: criticalFiles[0], status: "quarantined" },
      { path: supplementalFiles[0], status: "quarantined" },
      { path: supplementalFiles[1], status: "released" },
      { path: "src/unrelated.test.ts", status: "quarantined" },
    ])).toEqual([criticalFiles[0], supplementalFiles[0]]);
  });
});
