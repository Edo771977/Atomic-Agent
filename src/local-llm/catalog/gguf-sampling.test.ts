import { afterEach, expect, it } from "vitest";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { encodeSyntheticGguf } from "./gguf-metadata.fixtures.js";
import { loadModelSamplingDefaults, samplingFromGgufKeys } from "./gguf-sampling.js";

const temp = realpathSync.native(tmpdir());
const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(temp, "w283-sampling-"));
  const tail = relative(temp, realpathSync.native(root));
  if (!tail.startsWith("w283-sampling-") || tail.includes(sep)) throw new Error("invalid temporary root");
  roots.push(root);
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) {
    const tail = relative(temp, realpathSync.native(root));
    if (!tail.startsWith("w283-sampling-") || tail.includes(sep)) throw new Error("refusing fixture cleanup");
    rmSync(root, { recursive: true, force: true });
  }
});

it("refuses large or out-of-range values before rounding untrusted numeric fields", () => {
  expect(samplingFromGgufKeys({
    "general.sampling.top_k": 10_000_000,
    "general.sampling.penalty_last_n": 10_000_000,
    "general.sampling.top_p": 1.00000001,
    "general.sampling.temp": -0.5,
    "general.sampling.min_p": 0.125,
  })).toEqual({ minP: 0.125 });
});

it("takes only bounded GGUF header fields, leaving adjacent generation files alone", () => {
  const root = fixture();
  const path = join(root, "fixture.gguf");
  writeFileSync(path, encodeSyntheticGguf({ "general.sampling.temp": 0.5 }));
  writeFileSync(join(root, "generation_config.json"), JSON.stringify({ top_k: 901 }));
  expect(loadModelSamplingDefaults(path)).toEqual({ temperature: 0.5 });
});

it("invalidates recommendations when a file is replaced at the same path", () => {
  const root = fixture();
  const path = join(root, "fixture.gguf");
  writeFileSync(path, encodeSyntheticGguf({ "general.sampling.temp": 0.5 }));
  expect(loadModelSamplingDefaults(path)).toEqual({ temperature: 0.5 });
  rmSync(path);
  writeFileSync(path, encodeSyntheticGguf({ "general.sampling.temp": 0.875 }));
  expect(loadModelSamplingDefaults(path)).toEqual({ temperature: 0.875 });
});

it("keeps malformed files and valid keys outside the header budget out", () => {
  const root = fixture();
  const path = join(root, "fixture.gguf");
  writeFileSync(path, encodeSyntheticGguf({ "general.sampling.temp": 0.5 }, { magic: 0x1234 }));
  expect(loadModelSamplingDefaults(path)).toBeNull();
  writeFileSync(path, encodeSyntheticGguf({
    "fixture.large": "x".repeat(8 * 1024 * 1024),
    "general.sampling.temp": 0.5,
  }));
  expect(loadModelSamplingDefaults(path)).toBeNull();
});
