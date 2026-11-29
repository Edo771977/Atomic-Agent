import { clearProcessSecretsForTests, registerProcessSecret } from "../error-reporting/process-secrets.js";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createFakeKeyring } from "./fake-keyring-test-helpers.js";
import { setDotenvKey } from "./dotenv-writer.js";
import { loadDotenvFromStateDir } from "./load-dotenv.js";
import { isKeychainSecretName, KEYCHAIN_SERVICE, SecretKeychain } from "./secret-store.js";
import { moveSecretsToKeychain } from "./secrets-migration.js";
import { writeProviderApiKeyToDotenv } from "./llm-provider-commands.js";
import { writeSwarmUnitToken } from "../channels/swarm/swarm-settings.js";
import { writeFieldValue } from "../integrations/integration-secrets.js";

const name = "ATOMIC_AGENT_API_KEY";
const sentinel = "w52KeychainLegacy_opaque_7281";
const dirs: string[] = [];
const original = process.env[name];
const originalState = process.env.ATOMIC_AGENT_STATE_DIR;
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "w52-keychain-")); dirs.push(dir);
  const fake = createFakeKeyring();
  return { dir, fake, kc: new SecretKeychain(() => fake.module) };
}
afterEach(() => {
  vi.restoreAllMocks();
  clearProcessSecretsForTests();
  if (original === undefined) delete process.env[name]; else process.env[name] = original;
  if (originalState === undefined) delete process.env.ATOMIC_AGENT_STATE_DIR; else process.env.ATOMIC_AGENT_STATE_DIR = originalState;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
it("never migrates the launch-only owner key to the keychain", () => {
  const {dir, fake, kc} = setup();
  writeFileSync(join(dir, ".env"), `${name}=${sentinel}\n`);
  expect(moveSecretsToKeychain(dir, kc).moved).not.toContain(name);
  expect(isKeychainSecretName(name)).toBe(false);
  expect(fake.store.has(`${KEYCHAIN_SERVICE}/${name}`)).toBe(false);
  expect(readFileSync(join(dir, ".env"), "utf8")).toContain(sentinel);
});
it("setDotenvKey leaves the owner key out of an enabled keychain", () => {
  const {dir, fake, kc} = setup();
  writeFileSync(join(dir, "secrets-store.json"), JSON.stringify({store: "keychain", keychainKeys: []}));
  setDotenvKey(dir, name, sentinel, kc);
  expect(fake.store.has(`${KEYCHAIN_SERVICE}/${name}`)).toBe(false);
  expect(readFileSync(join(dir, ".env"), "utf8")).toContain(sentinel);
});
it("ignores a legacy keychain owner entry on every reload with a value-free warning", () => {
  const {dir, fake, kc} = setup();
  fake.store.set(`${KEYCHAIN_SERVICE}/${name}`, sentinel);
  writeFileSync(join(dir, "secrets-store.json"), JSON.stringify({store: "keychain", keychainKeys: [name]}));
  registerProcessSecret("serve-api-key", "ActualServeOwner_842kLmOpaque");
  const warnings: string[] = [];
  vi.spyOn(process.stderr, "write").mockImplementation(chunk => { warnings.push(String(chunk)); return true; });
  delete process.env[name];
  const result = loadDotenvFromStateDir(dir, {keychain: kc});
  expect(process.env[name]).toBeUndefined();
  expect(result.skipped).toContain(name);
  expect(fake.calls).toBe(0);
  expect(warnings.join(" ")).toContain(name);
  expect(warnings.join(" ")).not.toContain(sentinel);
});
it.each(["provider", "integration", "swarm"])("the %s live writer cannot restore the owner key", writer => {
  const {dir} = setup();
  delete process.env[name];
  process.env.ATOMIC_AGENT_STATE_DIR = dir;
  if (writer === "provider") writeProviderApiKeyToDotenv("openrouter", sentinel, name);
  if (writer === "integration") writeFieldValue(dir, {key: "key", label: "key", envVar: name, secret: true, required: false}, sentinel);
  if (writer === "swarm") writeSwarmUnitToken({stateDir: dir, userConfigFile: join(dir, "config.json")}, name, sentinel);
  expect(process.env[name]).toBeUndefined();
});
