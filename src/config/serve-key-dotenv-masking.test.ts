import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { compressToolResult } from "../compressor/result-compressor.js";
import { loadDotenvFromStateDir } from "./load-dotenv.js";
import { runtimeKnownSecrets } from "../runtime/runtime-known-secrets.js";
import { maskResultSecrets } from "../tools/tool-output-secrets.js";
import { processSecrets, clearProcessSecretsForTests } from "../error-reporting/process-secrets.js";
const dirs: string[] = [];
const original = process.env.ATOMIC_AGENT_API_KEY;
afterEach(() => { clearProcessSecretsForTests(); for(const dir of dirs.splice(0)) rmSync(dir, {recursive: true, force: true});
  if(original === undefined) delete process.env.ATOMIC_AGENT_API_KEY; else process.env.ATOMIC_AGENT_API_KEY = original; });
it("masks the excluded dotenv owner value in ordinary runtime tool output without exporting it", () => {
  const dir = mkdtempSync(join(tmpdir(), "w52-dotenv-mask-")); dirs.push(dir);
  const value = "opaqueDotenvOwner_72983_plain";
  delete process.env.ATOMIC_AGENT_API_KEY;
  writeFileSync(join(dir, ".env"), `ATOMIC_AGENT_API_KEY=${value}\n`);
  loadDotenvFromStateDir(dir);
  expect(process.env.ATOMIC_AGENT_API_KEY).toBeUndefined();
  // Config masking must not create a server-lifetime registration or enable its trace policy.
  expect(processSecrets()).toEqual([]);
  const result = maskResultSecrets({tool: "os.fs.read", status: "ok", summary: value, details: {}, truncated: false}, runtimeKnownSecrets({}));
  expect(result.summary).not.toContain(value);
  expect(result.summary).toContain("redacted:");
});

it("masks the ignored dotenv owner before tool summaries are cut", () => {
  const dir = mkdtempSync(join(tmpdir(), "w52-dotenv-cut-")); dirs.push(dir);
  const value = "OpaqueOwnerWithoutVendorShape".repeat(10);
  delete process.env.ATOMIC_AGENT_API_KEY;
  writeFileSync(join(dir, ".env"), `ATOMIC_AGENT_API_KEY=${value}\n`);
  loadDotenvFromStateDir(dir);
  const result = compressToolResult({tool: "os.fs.read", status: "ok", output: value}, {maxSummaryLength: 80});
  expect(result.summary).not.toContain(value.slice(0, 35));
  expect(result.summary).toContain("redacted:");
});
