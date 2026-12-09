import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { getToolDescriptorByName } from "./tool-descriptors.js";
it("pins the intentional #1905 sw4 catalog and closed schema bytes", () => {
  // Deliberate new prefix: one rare LSP tool; no session-dependent policy in this descriptor.
  expect(createHash("sha256").update(JSON.stringify(getToolDescriptorByName("os.code.lsp"))).digest("hex")).toBe("9708297cdbb84aa33fe80c4b2dd98f7ac037a50c53f14c0c82da414607a5ee4b");
});
