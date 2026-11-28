import { expect, it } from "vitest";
import { providerImportReason } from "./provider-import-reason.js";

it("uses only the source filename in withholding guidance", () => {
  const result = providerImportReason("fixture", "C:/private/location/config.json", { keyless: false, droppedKeySources: ["apiKeyCommand"] });
  expect(result.reason).toContain("config.json");
  expect(result.reason).not.toContain("private/location");
});
