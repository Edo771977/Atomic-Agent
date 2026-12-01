import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
it("keeps headless guidance before acknowledgements via the CLI guide", () => {
  const root = readFileSync("README.md", "utf8");
  const acknowledgements = root.indexOf("## Acknowledgements");
  expect(acknowledgements).toBeGreaterThan(0);
  expect(root.slice(0, acknowledgements)).toContain("src/cli/README.md");
  expect(root.slice(acknowledgements)).not.toContain("--prompt-file");
});
it("documents the implicit handoff exclusion of private chats", () => {
  const cli = readFileSync("src/cli/README.md", "utf8");
  expect(cli).toMatch(/Implicit chat selection[^\n]*private/);
});
