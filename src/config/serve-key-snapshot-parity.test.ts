import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadDotenvFromStateDir } from "./load-dotenv.js";
import { createFakeKeyring } from "./fake-keyring-test-helpers.js";
import { KEYCHAIN_SERVICE, SecretKeychain } from "./secret-store.js";
import { clearProcessSecretsForTests } from "../error-reporting/process-secrets.js";
import { knownSecretsFromEnv, maskSecrets, maskSecretsDeep } from "../error-reporting/secret-detector.js";
import { containsSecret } from "../memory/memory-secret-guard.js";
import { compressToolResult } from "../compressor/result-compressor.js";

const name = "ATOMIC_AGENT_API_KEY";
const original = process.env[name];
type Source = "dotenv" | "keychain";
let dir: string;
beforeEach(() => {
  clearProcessSecretsForTests(); delete process.env[name];
  dir = mkdtempSync(join(tmpdir(), "w52-snapshot-parity-"));
});
afterEach(() => {
  vi.restoreAllMocks(); clearProcessSecretsForTests();
  if (original === undefined) delete process.env[name]; else process.env[name] = original;
  rmSync(dir, { recursive: true, force: true });
});
function load(source: Source, value: string): void {
  if (source === "dotenv") {
    writeFileSync(join(dir, ".env"), `${name}="${value}"\n`);
    loadDotenvFromStateDir(dir);
  } else {
    writeFileSync(join(dir, "secrets-store.json"), JSON.stringify({ store: "keychain", keychainKeys: [name] }));
    const fake = createFakeKeyring(); fake.store.set(`${KEYCHAIN_SERVICE}/${name}`, value);
    loadDotenvFromStateDir(dir, { keychain: new SecretKeychain(() => fake.module) });
  }
}
function deep(text: string): object {
  let node: object = { text };
  for (let level = 0; level < 40; level++) node = { child: node };
  return node;
}
function baseline(value: string, text: string, bare: string, payload: object) {
  process.env[name] = value;
  const known = knownSecretsFromEnv();
  const expected = {
    memory: containsSecret(bare), text: maskSecrets(text, known),
    compressor: compressToolResult({ tool: "os.fs.read", status: "ok", output: text }).summary,
    deep: maskSecretsDeep(payload, known),
  };
  delete process.env[name];
  return expected;
}

describe("sixth review: configured padding follows environment normalization", () => {
  const core = "Strong_R35Value99xyz";
  const cases: { source: Source; label: string; before: string; after: string }[] = [
    { source: "keychain", label: "echo LF", before: "", after: "\n" },
    { source: "keychain", label: "echo CRLF", before: "", after: "\r\n" },
    { source: "keychain", label: "leading tab", before: "\t", after: "" },
    { source: "keychain", label: "surrounding spaces", before: " ", after: " " },
    { source: "keychain", label: "mixed padding", before: " \t", after: "\t " },
    { source: "dotenv", label: "quoted leading tab", before: "\t", after: "" },
    { source: "dotenv", label: "quoted surrounding spaces", before: " ", after: " " },
    { source: "dotenv", label: "quoted trailing space", before: "", after: " " },
    { source: "dotenv", label: "quoted mixed padding", before: "\t ", after: " \t" },
  ];
  for (const surface of ["memory", "text", "compressor", "deep"] as const) {
    it.each(cases)(`${surface}: $source $label masks the unpadded value and preserves surrounding text`, ({ source, before, after }) => {
      const raw = before + core + after, bare = `reference:${core}!`;
      const text = `${bare} \t${core}\r\n tail`, payload = deep(bare);
      const expected = baseline(raw, text, bare, payload);
      load(source, raw);
      expect(process.env[name]).toBeUndefined();
      const actual = {
        memory: () => containsSecret(bare), text: () => maskSecrets(text, knownSecretsFromEnv()),
        compressor: () => compressToolResult({ tool: "os.fs.read", status: "ok", output: text }).summary,
        deep: () => maskSecretsDeep(payload, knownSecretsFromEnv()),
      };
      expect(actual[surface]()).toEqual(expected[surface]);
      expect(knownSecretsFromEnv().find(secret => secret.label === name)?.value).toBe(core);
      expect(maskSecrets(text, knownSecretsFromEnv())).toContain(" \t[redacted:ATOMIC_AGENT_API_KEY]\r\n tail");
    });
  }
});


describe("sixth review: configured values use inferred substring matching", () => {
  const values = [
    "test", "x", "changeme", "12345", "secret", "Ab3dEf9", "abcdefgh", "12345678",
    "Ab3dEf9h", "Ab3dEf9hQQ", "Ab3dEf9h1234567", "Ab3dEf9h12345678",
  ];
  const cases = (["dotenv", "keychain"] as const).flatMap(source => values.flatMap(value =>
    (["separate", "attached"] as const).map(placement => ({ source, value, length: value.length, placement }))));
  for (const surface of ["memory", "text", "compressor", "deep"] as const) {
    it.each(cases)(`${surface}: $source length=$length $placement has the same output as environment inference`, ({ source, value, placement }) => {
      const text = placement === "attached" ? `id_${value}_x pre${value}` : `ok ${value} done`;
      const payload = deep(text), expected = baseline(value, text, text, payload);
      load(source, value);
      expect(process.env[name]).toBeUndefined();
      const actual = {
        memory: () => containsSecret(text), text: () => maskSecrets(text, knownSecretsFromEnv()),
        compressor: () => compressToolResult({ tool: "os.fs.read", status: "ok", output: text }).summary,
        deep: () => maskSecretsDeep(payload, knownSecretsFromEnv()),
      };
      expect(actual[surface]()).toEqual(expected[surface]);
      if ([8, 10, 15, 16].includes(value.length) && value.startsWith("Ab3")) {
        expect(containsSecret(text)).toBe(true);
        expect(maskSecrets(text, knownSecretsFromEnv())).not.toContain(value);
      } else expect(maskSecretsDeep(payload, knownSecretsFromEnv())).toBe(payload);
    });
  }
});
