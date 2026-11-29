import { afterEach, expect, it } from "vitest";
import { maskSecrets } from "./secret-detector.js";
import { clearProcessSecretsForTests, processSecrets, registerProcessSecret } from "./process-secrets.js";

afterEach(clearProcessSecretsForTests);
it("masks the canonical URL-encoded serve key and releases all its registrations", () => {
  const key = "opaque+serve/key?percent%token#value";
  const release = registerProcessSecret("serve-api-key", key);
  const encoded = encodeURIComponent(key);
  expect(maskSecrets("url contains " + encoded, processSecrets())).toBe("url contains [redacted:serve-api-key]");
  expect(maskSecrets(key, processSecrets())).toBe("[redacted:serve-api-key]");
  release();
  expect(processSecrets()).toEqual([]);
});
