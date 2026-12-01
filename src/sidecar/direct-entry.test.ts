import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { isDirectEntry } from "./direct-entry.js";

it.each(["main.js", "folder with spaces/main.js", "percent% hash# unicode-è/main.js"])("recognizes the canonical entry URL: %s", path => {
  const entry = resolve(path);
  expect(isDirectEntry(pathToFileURL(entry).href, entry)).toBe(true);
});

it("resolves a relative argv entry path", () => {
  expect(isDirectEntry(pathToFileURL(resolve("main.js")).href, "main.js")).toBe(true);
});

it("does not start a module imported by a different entry", () => {
  expect(isDirectEntry(pathToFileURL(resolve("main.js")).href, resolve("host.js"))).toBe(false);
});

it("does not start when argv has no entry path", () => {
  expect(isDirectEntry(pathToFileURL(resolve("main.js")).href, undefined)).toBe(false);
});
