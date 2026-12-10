import { expect, it } from "vitest";
import { nativeFixturePassed } from "./sandbox-native-test-result.js";
it("accepts one executed native case, including ANSI and other filtered cases", () => {
  expect(nativeFixturePassed("Tests 1 passed | 3 skipped (4)\n")).toBe(true);
  expect(nativeFixturePassed("  Tests \u001b[32m1 passed\u001b[39m (1)\n")).toBe(true);
});
it.each(["No test files found", "Tests 0 passed (0)", "Tests 11 passed (11)", "Tests 2 passed (2)", "Tests 1 passed | 1 failed (2)", "a test called 1 passed", "Tests 1 passed | 3 skipped (5)", "Tests 1 passed (1)\nTests 1 passed (1)"])("rejects a changed selector or misleading child output: %s", output => {
  expect(nativeFixturePassed(output)).toBe(false);
});
