import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { diarizeCommand } from "./diarize-command.js";
import { diarizeEnv } from "../tools/audio/diarize-run.js";
import { DIARIZE_MODELS, diarizeModelPath, managedDiarizeBinary } from "../tools/audio/diarize-release.js";

describe("local diarization admission", () => {
  let data: string;
  beforeEach(() => { data = mkdtempSync(join(tmpdir(), "diarize-admission-")); });
  afterEach(() => { vi.unstubAllEnvs(); rmSync(data, { recursive: true, force: true }); });

  it.each(["ATOMIC_AGENT_OFFLINE", "ATOMIC_AGENT_TOOL_CHILD"])("refuses installation before transport when %s is set", async name => {
    vi.stubEnv(name, "1");
    const download = vi.fn(async () => { throw new Error("transport should not be called"); });
    const status = await diarizeCommand(["install", "--json"], { dataDir: () => data, platform: "linux", arch: "x64", write: () => {}, install: { download } });
    expect(status).toBe(1);
    expect(download).not.toHaveBeenCalled();
  });

  it("keeps an existing managed installation when removal comes from a tool child", async () => {
    const binary = managedDiarizeBinary(data, "linux");
    mkdirSync(dirname(binary), { recursive: true });
    writeFileSync(binary, "inert fixture");
    vi.stubEnv("ATOMIC_AGENT_TOOL_CHILD", "1");
    expect(await diarizeCommand(["remove"], { dataDir: () => data, write: () => {} })).toBe(1);
  });

  it("does not execute an unverified existing engine with same-size model fixtures", async () => {
    const binary = managedDiarizeBinary(data, "linux");
    mkdirSync(dirname(binary), { recursive: true });
    writeFileSync(binary, "inert fixture");
    for (const model of DIARIZE_MODELS) {
      const path = diarizeModelPath(data, model);
      writeFileSync(path, "");
      truncateSync(path, model.sizeBytes);
    }
    const run = vi.fn(async () => ({ ok: true, spans: [] }));
    const result = await diarizeCommand(["run", "fixture.wav"], { dataDir: () => data, platform: "linux", arch: "x64", write: () => {}, run });
    expect(result).toBe(1);
    expect(run).not.toHaveBeenCalled();
  });

  it.each(["linux", "darwin", "win32"] as const)("passes no provider or owner credentials or untrusted loader settings on %s", platform => {
    const env = diarizeEnv("/managed/bin/diarizer", platform, {
      ATOMIC_AGENT_API_KEY: "owner-fixture", OPENAI_API_KEY: "provider-fixture",
      OTHER: "owner-fixture", LD_PRELOAD: "/untrusted", DYLD_LIBRARY_PATH: "/untrusted",
      PATH: "/untrusted", TAR_OPTIONS: "untrusted", SYSTEMROOT: "C:\\Windows",
    });
    expect(Object.values(env).join(" ")).not.toMatch(/owner-fixture|provider-fixture|untrusted/);
  });
});
