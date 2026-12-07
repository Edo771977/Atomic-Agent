import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";

it("until: disabled shell descriptor has the reviewed intentional prefix", async () => {
  vi.stubEnv("ATOMIC_AGENT_SANDBOX", "off");
  vi.resetModules();
  try {
    const { getToolDescriptorByName } = await import("./tool-descriptors.js");
    const serialized = JSON.stringify(getToolDescriptorByName("os.shell.run"));
    // Intentional stable-prefix change for until (upstream #1792): description, textual
    // command/wait schemas, JSON schema and compact projection; sandbox remains off.
    expect(createHash("sha256").update(serialized).digest("hex")).toBe(
      "a9647999bdd8bbb813d8ac525f8f6fe04d3fe00c4af5b6ad79ebabb0a7b2ad6e",
    );
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

it("textual shell schema offers until for both command and wait forms", async () => {
  const { getToolDescriptorByName } = await import("./tool-descriptors.js");
  const text = getToolDescriptorByName("os.shell.run")!.argsSchema;
  expect(text.match(/until\?: string/g)).toHaveLength(2);
});
