import { expect, it } from "vitest";
import { parseForkPoint } from "./channel-fork.js";

it.each([
  ["", 3], ["1", 1], [" 2 ", 2], ["3", 3], ["0", null], ["4", null],
  ["1.5", null], ["-1", null], ["9007199254740993", null], ["text", null],
] as const)("selects only a valid one-based question", (input, expected) => {
  expect(parseForkPoint(input, 3)).toBe(expected);
});
