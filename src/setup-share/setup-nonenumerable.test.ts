import { expect, it } from "vitest";
import { buildShareableConfig } from "./redact-setup-config.js";
it("rejects non-enumerable accessors before any section read", () => {
  let read = false;
  const raw = Object.defineProperty({}, "llm", { get() { read = true; return { providers: [] }; } });
  expect(() => buildShareableConfig(raw)).toThrow();
  expect(read).toBe(false);
});
