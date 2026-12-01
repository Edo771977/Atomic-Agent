import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

describe("W10.2 complete-step cost gate", () => {
  it("runs the entire paired file unconditionally outside the ordinary suite", () => {
    const workflow = parse(readFileSync(new URL("../.github/workflows/test.yml", import.meta.url), "utf8"));
    const job = workflow.jobs["w102-cost"];
    expect(job).toBeDefined();
    expect(job.if).toBeUndefined();
    expect(job.needs).toBeUndefined();
    expect(job["continue-on-error"]).toBeUndefined();
    expect(job["timeout-minutes"]).toBeGreaterThanOrEqual(60);
    expect(job.env.ATOMIC_AGENT_W102_COST_GATE).toBe("1");
    expect(workflow.env?.ATOMIC_AGENT_W102_COST_GATE).toBeUndefined();
    expect(workflow.jobs.test.env?.ATOMIC_AGENT_W102_COST_GATE).toBeUndefined();
    const step = job.steps.find((entry: { run?: string }) => entry.run === "node scripts/run-tests.mjs src/agent/step/step-main-parity.test.ts");
    expect(step).toBeDefined();
    expect(step.if).toBeUndefined();
    expect(step["continue-on-error"]).toBeUndefined();
  });
});
