import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadDotenvFromStateDir } from "./load-dotenv.js";
import { createFakeKeyring } from "./fake-keyring-test-helpers.js";
import { KEYCHAIN_SERVICE, SecretKeychain } from "./secret-store.js";
import { clearProcessSecretsForTests, registerProcessSecret } from "../error-reporting/process-secrets.js";
import { knownSecretsFromEnv, maskSecrets, maskSecretsDeep } from "../error-reporting/secret-detector.js";
import { containsSecret } from "../memory/memory-secret-guard.js";
import { compressToolResult } from "../compressor/result-compressor.js";

const name = "ATOMIC_AGENT_API_KEY";
const original = process.env[name];
let dir: string;
beforeEach(() => {
  clearProcessSecretsForTests();
  delete process.env[name];
  dir = mkdtempSync(join(tmpdir(), "w52-weak-snapshot-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  clearProcessSecretsForTests();
  if (original === undefined) delete process.env[name]; else process.env[name] = original;
  rmSync(dir, { recursive: true, force: true });
});
function load(source: "dotenv" | "keychain", value: string): void {
  if (source === "dotenv") {
    writeFileSync(join(dir, ".env"), `${name}="${value}"\n`);
    loadDotenvFromStateDir(dir);
  } else {
    writeFileSync(join(dir, "secrets-store.json"), JSON.stringify({ store: "keychain", keychainKeys: [name] }));
    const fake = createFakeKeyring();
    fake.store.set(`${KEYCHAIN_SERVICE}/${name}`, value);
    loadDotenvFromStateDir(dir, { keychain: new SecretKeychain(() => fake.module) });
  }
}
function deep(text: string): object {
  let node: object = { text };
  for (let level = 0; level < 40; level++) node = { child: node };
  return node;
}

it("warns once per process for discarded weak snapshots across dotenv and legacy reloads, without their values", () => {
  const warnings: string[] = [];
  vi.spyOn(process.stderr, "write").mockImplementation(chunk => { warnings.push(String(chunk)); return true; });
  load("dotenv", "changeme");
  load("dotenv", "x");
  load("keychain", "test");
  load("keychain", "12345");
  const discarded = warnings.filter(text => text.includes("masking") && text.includes(name));
  expect(discarded).toHaveLength(1);
  expect(discarded[0]).toContain("weak");
  for (const value of ["changeme", "12345", "test"]) expect(warnings.join(" ")).not.toContain(value);
  expect(process.env[name]).toBeUndefined();
});

const values = ["test", "x", "changeme", "12345", "secret", "ordinaryword", " test ", "OpaqueOwner_573qNzStrong"];
const cases = (["dotenv", "keychain"] as const).flatMap(source => values.map(value => ({ source, value })));
for (const surface of ["memory", "text", "compressor", "deep"] as const) {
  it.each(cases)(`${surface}: $source $value retains main's inferred-secret admission`, ({ source, value }) => {
    const text = `please ${value} later in the ${value} file`;
    const payload = deep(text);
    // Simulate main's environment ingress before loading the masking-only snapshot.
    process.env[name] = value;
    const baselineKnown = knownSecretsFromEnv();
    const expected = {
      memory: containsSecret(text),
      text: maskSecrets(text, baselineKnown),
      compressor: compressToolResult({ tool: "os.fs.read", status: "ok", output: text }).summary,
      deep: maskSecretsDeep(payload, baselineKnown),
    };
    delete process.env[name];
    load(source, value);
    expect(process.env[name]).toBeUndefined();
    const actual = {
      memory: () => containsSecret(text),
      text: () => maskSecrets(text, knownSecretsFromEnv()),
      compressor: () => compressToolResult({ tool: "os.fs.read", status: "ok", output: text }).summary,
      deep: () => maskSecretsDeep(payload, knownSecretsFromEnv()),
    };
    expect(actual[surface]()).toEqual(expected[surface]);
    if (value === "OpaqueOwner_573qNzStrong") {
      expect(containsSecret(text)).toBe(true);
      expect(JSON.stringify(maskSecretsDeep(payload, knownSecretsFromEnv()))).not.toContain(value);
    } else {
      expect(knownSecretsFromEnv().some(secret => secret.value === value)).toBe(false);
      expect(maskSecretsDeep(payload, knownSecretsFromEnv())).toBe(payload);
    }
  });
}

it("still masks an explicitly registered active serve key even when it is short", () => {
  const release = registerProcessSecret("serve-api-key", "test");
  try {
    expect(maskSecrets("ok test done", knownSecretsFromEnv())).toContain("[redacted:serve-api-key]");
    expect(containsSecret("remember test later")).toBe(true);
  } finally { release(); }
});
