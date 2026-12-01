import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("scopes the W5.1b parity claim and records the seven intentional level-5 agent-run differences", () => {
  const review = readFileSync(new URL("../docs/reviews/w51b-review-corrections.md", import.meta.url), "utf8");
  expect(review).toMatch(/seven intentional differences[\s\S]*?marker removal[\s\S]*?atag run[\s\S]*?level 5/);
  expect(review).toContain("does not establish parity of complete tool authorization");
  expect(review).not.toContain("zero differences from exact main");
});
