import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps marker imports independent of the owner's credential integration", () => {
  const source = readFileSync(new URL("./marker-reset-source.ts", import.meta.url), "utf8");
  expect(source).toContain('from "./marker-command-bindings.js"');
  expect(source).not.toContain('from "./credential-parameters.js"');
});
it("provides marker-owned command parameter syntax", async () => {
  const { markerCommandParameter } = await import("./marker-command-bindings.js");
  expect(markerCommandParameter("${!name}")).toMatchObject({ name: "name", indirect: true });
  expect(markerCommandParameter("$1")).toMatchObject({ name: "1", positional: true });
  expect(markerCommandParameter("plain-data")).toBeUndefined();
});
it("provides marker-owned printf and local binding syntax", async () => {
  const { markerPrintfAssignment, markerParameterBindings } = await import("./marker-command-bindings.js");
  expect(markerPrintfAssignment(["printf", "-v", "name", "%s", "value"])).toEqual({ name: "name", args: ["%s", "value"] });
  expect(markerParameterBindings("read -r name; printf -v command %s atag")).toEqual(new Set(["name", "command"]));
});
