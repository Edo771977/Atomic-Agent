import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("registers only inert recipe inspection after the existing runtime boundary", () => {
  const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
  expect(source).toContain('name: "recipe"');
  expect(source).toContain("run: recipeCommand");
  expect(source.indexOf("await enforceCliToolBoundary(")).toBeLessThan(source.indexOf("return descriptor.run(rest)"));
});
