import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadDotenvFromStateDir } from "./load-dotenv.js";
import { createFakeKeyring } from "./fake-keyring-test-helpers.js";
import { KEYCHAIN_SERVICE, SecretKeychain } from "./secret-store.js";
import { clearProcessSecretsForTests } from "../error-reporting/process-secrets.js";
import { knownSecretsFromEnv } from "../error-reporting/secret-detector.js";

it("skips empty configured owners silently without consuming the later weak-value warning", () => {
  const name = "ATOMIC_AGENT_API_KEY", original = process.env[name];
  const dir = mkdtempSync(join(tmpdir(), "w52-empty-snapshot-")), warnings: string[] = [];
  clearProcessSecretsForTests(); delete process.env[name];
  const stderr = vi.spyOn(process.stderr, "write").mockImplementation(chunk => { warnings.push(String(chunk)); return true; });
  const weakWarnings = () => warnings.filter(text => text.includes(name) && text.includes("masking"));
  try {
    for (const blank of ["", " ", "\t"]) {
      writeFileSync(join(dir, ".env"), `${name}="${blank}"\n`);
      loadDotenvFromStateDir(dir);
      expect(weakWarnings()).toEqual([]);
      expect(knownSecretsFromEnv({}).some(secret => secret.label === name)).toBe(false);
    }
    writeFileSync(join(dir, "secrets-store.json"), JSON.stringify({ store: "keychain", keychainKeys: [name] }));
    const fake = createFakeKeyring(), kc = new SecretKeychain(() => fake.module);
    for (const blank of ["", "\n", "\r\n", "\t", " "]) {
      fake.store.set(`${KEYCHAIN_SERVICE}/${name}`, blank);
      loadDotenvFromStateDir(dir, { keychain: kc });
      // The existing once-only legacy-entry notice is separate from weak-value warnings.
      expect(weakWarnings()).toEqual([]);
      expect(knownSecretsFromEnv({}).some(secret => secret.label === name)).toBe(false);
    }
    writeFileSync(join(dir, ".env"), `${name}=test\n`);
    loadDotenvFromStateDir(dir, { keychain: kc });
    fake.store.set(`${KEYCHAIN_SERVICE}/${name}`, "changeme");
    loadDotenvFromStateDir(dir, { keychain: kc });
    expect(weakWarnings()).toHaveLength(1);
    expect(warnings.join(" ")).not.toContain("test");
    expect(warnings.join(" ")).not.toContain("changeme");
    expect(process.env[name]).toBeUndefined();
  } finally {
    stderr.mockRestore(); clearProcessSecretsForTests();
    if (original === undefined) delete process.env[name]; else process.env[name] = original;
    rmSync(dir, { recursive: true, force: true });
  }
});
