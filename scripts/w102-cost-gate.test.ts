import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

describe("W10.2 complete-step cost gate", () => {
  it("runs the entire paired file unconditionally outside the ordinary suite", () => {
    const workflow = parse(readFileSync(new URL("../.github/workflows/test.yml", import.meta.url), "utf8"));
    const job = workflow.jobs["w102-cost"];
    expect(job).toBeDefined();
    expect(job.strategy.matrix.sample).toEqual([1, 2, 3]);
    expect(job.env.ATOMIC_AGENT_W102_SAMPLE).toBe("w102-${{ matrix.path }}-${{ matrix.sample }}.jsonl");
    expect(job.steps.at(-1)).toMatchObject({
      uses: "actions/upload-artifact@v4",
      with: { name: "w102-${{ matrix.path }}-${{ matrix.sample }}", "if-no-files-found": "error" },
    });
    expect(job.if).toBeUndefined();
    expect(job.needs).toBeUndefined();
    expect(job["continue-on-error"]).toBeUndefined();
    expect(job["timeout-minutes"]).toBeGreaterThanOrEqual(60);
    expect(job.env.ATOMIC_AGENT_W102_COST_GATE).toBe("1");
    expect(job.strategy["fail-fast"]).toBe(false);
    expect([...job.strategy.matrix.path].sort()).toEqual(["grammar", "native_tools", "skipped"]);
    expect(job.env.ATOMIC_AGENT_W102_COST_PATH).toBe("${{ matrix.path }}");
    expect(workflow.env?.ATOMIC_AGENT_W102_COST_GATE).toBeUndefined();
    expect(workflow.env?.ATOMIC_AGENT_W102_COST_PATH).toBeUndefined();
    expect(workflow.jobs.test.env?.ATOMIC_AGENT_W102_COST_GATE).toBeUndefined();
    expect(workflow.jobs.test.env?.ATOMIC_AGENT_W102_COST_PATH).toBeUndefined();
    const step = job.steps.find((entry: { run?: string }) => entry.run === "node scripts/run-tests.mjs src/agent/step/step-main-parity.test.ts");
    expect(step).toBeDefined();
    expect(step.if).toBeUndefined();
    expect(step["continue-on-error"]).toBeUndefined();

    const verdict = workflow.jobs["w102-verdict"];
    expect(verdict.name).toBe("W10.2 complete-step cost (${{ matrix.path }})");
    expect(verdict.needs).toBe("w102-cost");
    expect(verdict.if).toBe("${{ !cancelled() }}");
    expect(verdict["continue-on-error"]).toBeUndefined();
    expect(verdict.strategy["fail-fast"]).toBe(false);
    expect(verdict.strategy.matrix.path).toEqual(job.strategy.matrix.path);
    expect(verdict.env).toEqual({
      ATOMIC_AGENT_W102_COST_GATE: "1",
      ATOMIC_AGENT_W102_COST_PATH: "${{ matrix.path }}",
      ATOMIC_AGENT_W102_COLLECT_DIR: "w102-results",
    });
    expect(verdict.steps.at(-2)).toMatchObject({
      uses: "actions/download-artifact@v4",
      with: { pattern: "w102-${{ matrix.path }}-*", path: "w102-results", "merge-multiple": true },
    });
    expect(verdict.steps.at(-1).run).toBe(step.run);
    expect(verdict.steps.at(-1).if).toBeUndefined();
    expect(verdict.steps.at(-1)["continue-on-error"]).toBeUndefined();
  });
});
